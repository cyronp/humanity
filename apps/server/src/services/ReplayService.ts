import {
  type BreakReport,
  breakInterval,
  CheckRevision,
  ChecksResult,
  ChecksTrigger,
  type CheckSuite,
  checkSuitesOf,
  effectiveSettingsOf,
  type Investigation,
  InvestigationState,
  isNoProject,
  maskCommandSecrets,
  nextProbe,
  type Project,
  REPLAY_PAGE,
  type ReplayKind,
  type ReplayPage,
  ReplayProbe,
  type ReplayRevision,
  ReplayUnavailable,
  type RevisionComparison,
  type Session,
  SessionId,
  type SessionNotFound,
} from "@humanity/contracts"
import { Clock, Context, DateTime, Effect, Fiber, FileSystem, Layer, Option, Schema } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { SqlClient, SqlSchema } from "effect/sql"
import { createHash, randomUUID } from "node:crypto"
import { CheckpointStore } from "../checkpoints/CheckpointStore.ts"
import { CheckpointRepo } from "../db/CheckpointRepo.ts"
import { DecisionRepo } from "../db/DecisionRepo.ts"
import { SessionRepo } from "../db/SessionRepo.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { CaptureService } from "./CaptureService.ts"
import { makeDetachedWorktrees, removeUnlisted } from "./detachedWorktree.ts"
import { GitService } from "./GitService.ts"
import { projectEnvironmentVariables } from "./projectEnvironment.ts"
import { ProjectService } from "./ProjectService.ts"
import { type RecordedRun, revisionsOf, type StoredRevision, timelineOf } from "./replayTimeline.ts"
import { SessionService } from "./SessionService.ts"
import { runSuiteInProcess } from "./sessionScripts.ts"

const now = Effect.map(DateTime.now, DateTime.formatIso)
const MAX_DECISIONS = 500
const definitionOf = (suite: CheckSuite) => createHash("sha256").update(suite.command).digest("hex")

const RunRow = Schema.Struct({
  id: Schema.String,
  message_id: Schema.NullOr(Schema.String),
  trigger: ChecksTrigger,
  started_at: Schema.String,
  ended_at: Schema.NullOr(Schema.String),
  revision_json: Schema.NullOr(Schema.fromJsonString(CheckRevision)),
  final_revision_json: Schema.NullOr(Schema.fromJsonString(CheckRevision)),
  suites_json: Schema.fromJsonString(
    Schema.Array(Schema.Struct({ name: Schema.String, definition: Schema.String })),
  ),
  results_json: Schema.fromJsonString(Schema.Array(ChecksResult)),
})

const toRun = (row: typeof RunRow.Type): RecordedRun => ({
  id: row.id,
  messageId: row.message_id,
  trigger: row.trigger,
  startedAt: row.started_at,
  endedAt: row.ended_at,
  steady:
    row.revision_json !== null &&
    row.revision_json.fingerprint === row.final_revision_json?.fingerprint,
  suites: row.suites_json,
  results: row.results_json,
})

const InvestigationRow = Schema.Struct({
  id: Schema.String,
  session_id: SessionId,
  suite: Schema.String,
  command: Schema.String,
  state: InvestigationState,
  probes_json: Schema.fromJsonString(Schema.Array(ReplayProbe)),
  last_pass: Schema.NullOr(Schema.String),
  first_fail: Schema.NullOr(Schema.String),
  conclusive: Schema.Number,
  note: Schema.NullOr(Schema.String),
  started_at: Schema.String,
  ended_at: Schema.NullOr(Schema.String),
})

const toInvestigation = (row: typeof InvestigationRow.Type): Investigation => ({
  id: row.id,
  sessionId: row.session_id,
  suite: row.suite,
  command: row.command,
  state: row.state,
  probes: row.probes_json,
  lastPass: row.last_pass,
  firstFail: row.first_fail,
  conclusive: row.conclusive === 1,
  note: row.note,
  startedAt: row.started_at,
  endedAt: row.ended_at,
})

const refuse = (reason: string) => new ReplayUnavailable({ reason })

const shown = ({ commit: _commit, tree: _tree, ...revision }: StoredRevision): ReplayRevision =>
  revision

export class ReplayService extends Context.Service<
  ReplayService,
  {
    readonly timeline: (
      sessionId: string,
      options: {
        readonly before?: string | undefined
        readonly kinds?: ReadonlyArray<ReplayKind> | undefined
      },
    ) => Effect.Effect<ReplayPage, SessionNotFound>
    readonly revisions: (
      sessionId: string,
    ) => Effect.Effect<ReadonlyArray<ReplayRevision>, SessionNotFound>
    readonly compare: (
      sessionId: string,
      from: string,
      to: string,
    ) => Effect.Effect<RevisionComparison, SessionNotFound | ReplayUnavailable>
    readonly breaks: (
      sessionId: string,
    ) => Effect.Effect<ReadonlyArray<BreakReport>, SessionNotFound>
    readonly investigate: (
      sessionId: string,
      suite: string,
    ) => Effect.Effect<Investigation, SessionNotFound | ReplayUnavailable>
    readonly cancel: (investigationId: string) => Effect.Effect<Investigation, ReplayUnavailable>
  }
>()("humanity/ReplayService") {
  static readonly layer = Layer.effect(
    ReplayService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const sessions = yield* SessionService
      const repo = yield* SessionRepo
      const checkpoints = yield* CheckpointStore
      const checkpointRepo = yield* CheckpointRepo
      const decisions = yield* DecisionRepo
      const captures = yield* CaptureService
      const projects = yield* ProjectService
      const git = yield* GitService
      const fs = yield* FileSystem.FileSystem
      const config = yield* ServerConfig
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const worktrees = yield* makeDetachedWorktrees("replay")
      const scope = yield* Effect.scope
      const running = new Map<string, Fiber.Fiber<void>>()

      yield* sql`
        UPDATE investigations SET state = 'interrupted', ended_at = ${yield* now},
          note = 'Humanity closed while this was running.'
        WHERE state = 'running'
      `.pipe(Effect.orDie)
      const leftovers = yield* projects.list
      yield* Effect.forEach(leftovers, worktrees.clean, { discard: true }).pipe(
        Effect.ignore,
        Effect.forkIn(scope),
      )

      const findRuns = SqlSchema.findAll({
        Request: Schema.String,
        Result: RunRow,
        execute: (sessionId) =>
          sql`SELECT * FROM check_runs WHERE session_id = ${sessionId} ORDER BY rowid`,
      })
      const findInvestigations = SqlSchema.findAll({
        Request: Schema.String,
        Result: InvestigationRow,
        execute: (sessionId) =>
          sql`SELECT * FROM investigations WHERE session_id = ${sessionId} ORDER BY rowid DESC`,
      })
      const findInvestigation = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: InvestigationRow,
        execute: (id) => sql`SELECT * FROM investigations WHERE id = ${id}`,
      })

      const recorded = (sessionId: string) =>
        Effect.gen(function* () {
          const messages = yield* repo.listMessages(sessionId)
          const runs = (yield* findRuns(sessionId).pipe(Effect.orDie)).map(toRun)
          const starts = yield* checkpointRepo.listTurns(sessionId)
          const ends = (yield* checkpointRepo.listTurnRecords(sessionId)).map((each) => ({
            messageId: each.messageId,
            commit: each.endCommit,
            createdAt: each.createdAt,
          }))
          const trees = yield* checkpoints.trees(
            sessionId,
            [...starts, ...ends].map((each) => each.commit),
          )
          return {
            messages,
            runs,
            revisions: revisionsOf({ messages, starts, ends, runs, trees }),
          }
        })

      const timeline = Effect.fn("ReplayService.timeline")(function* (
        sessionId: string,
        options: {
          readonly before?: string | undefined
          readonly kinds?: ReadonlyArray<ReplayKind> | undefined
        },
      ) {
        yield* sessions.get(sessionId)
        const { messages, runs, revisions } = yield* recorded(sessionId)
        const all = timelineOf({
          messages,
          runs,
          revisions,
          toolCalls: yield* repo.listToolCalls(sessionId),
          decisions: yield* decisions.list({
            sessionId: SessionId.make(sessionId),
            limit: MAX_DECISIONS,
          }),
          captures: yield* captures.captures(sessionId),
          changes: yield* checkpointRepo.listTurnChanges(sessionId),
        })
        const kinds = options.kinds ?? []
        const matching =
          kinds.length === 0 ? all : all.filter((entry) => kinds.includes(entry.kind))
        const found =
          options.before === undefined
            ? -1
            : matching.findIndex((entry) => entry.id === options.before)
        const end = found === -1 ? matching.length : found
        const start = Math.max(0, end - REPLAY_PAGE)
        return {
          entries: matching.slice(start, end),
          before: start === 0 ? null : (matching[start]?.id ?? null),
          total: matching.length,
          restorable: revisions.filter((each) => each.available).length,
        }
      })

      const revisions = Effect.fn("ReplayService.revisions")(function* (sessionId: string) {
        yield* sessions.get(sessionId)
        return (yield* recorded(sessionId)).revisions.map(shown)
      })

      const compare = Effect.fn("ReplayService.compare")(function* (
        sessionId: string,
        from: string,
        to: string,
      ) {
        const session = yield* sessions.get(sessionId)
        const all = (yield* recorded(sessionId)).revisions
        const first = all.find((each) => each.id === from)
        const second = all.find((each) => each.id === to)
        if (first === undefined || second === undefined) {
          return yield* refuse("This point is not in the thread any more.")
        }
        const base = { from: shown(first), to: shown(second) }
        const missing = [first, second].find((each) => !each.available)
        if (missing !== undefined) {
          return { ...base, files: [], gap: missing.unavailableReason }
        }
        // The thread's folder may be gone; Git needs only some folder to run in.
        const folder = (yield* fs
          .exists(session.worktreePath)
          .pipe(Effect.orElseSucceed(() => false)))
          ? session.worktreePath
          : config.checkpointsDir
        const files = yield* checkpoints
          .fileDiffs(sessionId, folder, first.commit, second.commit)
          .pipe(Effect.mapError((error) => refuse(`Could not compare: ${error.reason}`)))
        return { ...base, files, gap: null }
      })

      const suitesOf = (project: Project) => checkSuitesOf(effectiveSettingsOf(project))

      const projectOf = (session: Session) =>
        isNoProject(session.projectId)
          ? Effect.succeed(undefined)
          : projects.get(session.projectId).pipe(Effect.orElseSucceed(() => undefined))

      const breaks = Effect.fn("ReplayService.breaks")(function* (sessionId: string) {
        const session = yield* sessions.get(sessionId)
        const project = yield* projectOf(session)
        const all = (yield* recorded(sessionId)).revisions
        const past = (yield* findInvestigations(sessionId).pipe(Effect.orDie)).map(toInvestigation)
        const current = new Map(
          (project === undefined ? [] : suitesOf(project)).map((suite) => [suite.name, suite]),
        )
        const names = [...new Set(all.flatMap((each) => each.checks.map((check) => check.suite)))]
        return names.map((suite): BreakReport => {
          const known = current.get(suite)
          const tested = all
            .flatMap((each) => each.checks)
            .findLast((check) => check.suite === suite && check.outcome === "failed")
          return {
            suite,
            interval: breakInterval(all, suite),
            approved: known !== undefined && tested?.definition === definitionOf(known),
            investigation: past.find((each) => each.suite === suite) ?? null,
          }
        })
      })

      const save = (investigation: Investigation) =>
        sql`
          UPDATE investigations SET state = ${investigation.state},
            probes_json = ${JSON.stringify(investigation.probes)},
            last_pass = ${investigation.lastPass}, first_fail = ${investigation.firstFail},
            conclusive = ${investigation.conclusive ? 1 : 0}, note = ${investigation.note},
            ended_at = ${investigation.endedAt}
          WHERE id = ${investigation.id}
        `.pipe(Effect.orDie)

      const probe = (
        session: Session,
        project: Project,
        suite: CheckSuite,
        revision: StoredRevision,
      ) =>
        Effect.gen(function* () {
          const start = Option.getOrUndefined(yield* checkpointRepo.earliest(session.id))?.head
          const base =
            start != null && (yield* git.hasCommit(project.localPath, start)) ? start : "HEAD"
          const result = yield* worktrees.use(
            project,
            base,
            (path) =>
              checkpoints.materialize(session.id, revision.commit, path).pipe(
                Effect.flatMap((listed) => removeUnlisted(git, fs, path, listed)),
                Effect.mapError(
                  (error) =>
                    `Could not restore the files: ${"reason" in error ? error.reason : error.message}`,
                ),
              ),
            (path) =>
              Effect.gen(function* () {
                const env = yield* projectEnvironmentVariables(fs, config, project.id)
                const started = yield* Clock.currentTimeMillis
                const ran = yield* runSuiteInProcess(spawner, path, env, suite, started)
                return {
                  ...ran,
                  command: maskCommandSecrets(ran.command),
                  output: maskCommandSecrets(ran.output).slice(-4096),
                }
              }),
          )
          return {
            revisionId: revision.id,
            outcome: result.outcome,
            result,
            error: null,
            at: yield* now,
          } satisfies ReplayProbe
        }).pipe(
          Effect.catch((error) =>
            Effect.map(now, (at): ReplayProbe => ({
              revisionId: revision.id,
              outcome: null,
              result: null,
              error: typeof error === "string" ? error : String(error),
              at,
            })),
          ),
        )

      const search = (
        session: Session,
        project: Project,
        suite: CheckSuite,
        first: Investigation,
        states: ReadonlyArray<StoredRevision>,
        skipped: ReadonlySet<string>,
        order: ReadonlyArray<string>,
      ) => {
        let current = first
        const test = (index: number) =>
          Effect.gen(function* () {
            const ran = yield* probe(session, project, suite, states[index]!)
            current = { ...current, probes: [...current.probes, ran] }
            yield* save(current)
            return ran
          })
        const finish = (change: Partial<Investigation>) =>
          Effect.gen(function* () {
            current = { ...current, state: "completed", ...change, endedAt: yield* now }
            yield* save(current)
          })
        const unclear = (ran: ReplayProbe) =>
          finish({
            state: ran.error === null ? "completed" : "failed",
            note:
              ran.error ??
              (ran.outcome === "timeout"
                ? "The check ran out of time, so the search stopped."
                : "The check gave no clear answer, so the search stopped."),
          })
        return Effect.gen(function* () {
          let low = 0
          let high = states.length - 1
          const newest = yield* test(high)
          if (newest.outcome === "passed") {
            return yield* finish({
              note: "The check passed here on the files it failed on before. It may be flaky, or depend on something outside the files.",
            })
          }
          if (newest.outcome !== "failed") return yield* unclear(newest)
          const oldest = yield* test(low)
          if (oldest.outcome === "failed") {
            return yield* finish({
              firstFail: states[high]!.id,
              note: "The check failed here on the files it passed on before. The cause may be outside the files.",
            })
          }
          if (oldest.outcome !== "passed") return yield* unclear(oldest)
          for (;;) {
            const at = nextProbe({ low, high })
            if (at === undefined) break
            const ran = yield* test(at)
            if (ran.outcome === "passed") low = at
            else if (ran.outcome === "failed") high = at
            else {
              current = { ...current, lastPass: states[low]!.id, firstFail: states[high]!.id }
              return yield* unclear(ran)
            }
          }
          const lastPass = states[low]!.id
          const firstFail = states[high]!.id
          const gap = order
            .slice(order.indexOf(lastPass) + 1, order.indexOf(firstFail))
            .some((id) => skipped.has(id))
          yield* finish({
            lastPass,
            firstFail,
            conclusive: !gap,
            note: gap ? "Some points between these two have no files left to test." : null,
          })
        }).pipe(
          Effect.onInterrupt(() =>
            finish({ state: "cancelled", note: "Cancelled before it was done." }),
          ),
          Effect.ensuring(Effect.sync(() => running.delete(first.id))),
        )
      }

      const investigate = Effect.fn("ReplayService.investigate")(function* (
        sessionId: string,
        name: string,
      ) {
        const session = yield* sessions.get(sessionId)
        const project = yield* projectOf(session)
        const suite =
          project === undefined ? undefined : suitesOf(project).find((each) => each.name === name)
        if (project === undefined || suite === undefined) {
          return yield* refuse("This check is not one of the project's any more.")
        }
        const past = yield* findInvestigations(sessionId).pipe(Effect.orDie)
        if (past.some((row) => running.has(row.id))) {
          return yield* refuse("Another search is running in this thread.")
        }
        const all = (yield* recorded(sessionId)).revisions
        const interval = breakInterval(all, name)
        if (interval._tag !== "Interval") {
          return yield* refuse("There is no pass followed by a failure to search between.")
        }
        const failing = all
          .find((each) => each.id === interval.firstFail)
          ?.checks.find((check) => check.suite === name)
        if (failing?.definition !== definitionOf(suite)) {
          return yield* refuse(
            "The command of this check changed since it failed. Run it again before searching.",
          )
        }
        const order = [interval.lastPass, ...interval.between, interval.firstFail]
        const range = order.map((id) => all.find((each) => each.id === id)!)
        if (!range[0]!.available || !range.at(-1)!.available) {
          return yield* refuse("The files of the last pass or of the first failure are gone.")
        }
        // A message sent right after a turn starts from the files that turn left.
        const states: Array<StoredRevision> = []
        for (const each of range) {
          if (!each.available) continue
          const last = states.at(-1)
          if (each.tree !== last?.tree) states.push(each)
        }
        if (states.length < 2) {
          return yield* refuse("The check passed and failed on the same files, so it may be flaky.")
        }
        const investigation: Investigation = {
          id: randomUUID(),
          sessionId: SessionId.make(sessionId),
          suite: name,
          command: maskCommandSecrets(suite.command),
          state: "running",
          probes: [],
          lastPass: null,
          firstFail: null,
          conclusive: false,
          note: null,
          startedAt: yield* now,
          endedAt: null,
        }
        yield* sql`INSERT INTO investigations ${sql.insert({
          id: investigation.id,
          session_id: sessionId,
          suite: name,
          command: investigation.command,
          state: "running",
          started_at: investigation.startedAt,
        })}`.pipe(Effect.orDie)
        const fiber = yield* search(
          session,
          project,
          suite,
          investigation,
          states,
          new Set(range.filter((each) => !each.available).map((each) => each.id)),
          order,
        ).pipe(Effect.forkIn(scope))
        running.set(investigation.id, fiber)
        return investigation
      })

      const cancel = Effect.fn("ReplayService.cancel")(function* (id: string) {
        const fiber = running.get(id)
        if (fiber !== undefined) yield* Fiber.interrupt(fiber)
        const row = Option.getOrUndefined(yield* findInvestigation(id).pipe(Effect.orDie))
        if (row === undefined) return yield* refuse("This search was deleted.")
        return toInvestigation(row)
      })

      return ReplayService.of({ timeline, revisions, compare, breaks, investigate, cancel })
    }),
  )
}
