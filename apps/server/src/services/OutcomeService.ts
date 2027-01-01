import {
  AgentProvider,
  ArenaComparability,
  ArenaDecision,
  type Attempt,
  AttemptKind,
  CheckRevision,
  type CheckSuite,
  ChecksOutcome,
  ChecksResult,
  checkSuitesOf,
  CompareUnavailable,
  effectiveSettingsOf,
  type FirstEvaluation,
  guessTaskCategory,
  isNoProject,
  type OutcomeHistory,
  ProjectId,
  ReasoningEffort,
  type Selection,
  type Session,
  SessionId,
  TaskCategory,
} from "@humanity/contracts"
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { createHash } from "node:crypto"
import { SessionRepo } from "../db/SessionRepo.ts"
import { PreferencesService } from "./PreferencesService.ts"
import { ProjectService } from "./ProjectService.ts"

const now = Effect.map(DateTime.now, DateTime.formatIso)
const definitionOf = (command: string) => createHash("sha256").update(command).digest("hex")

const Suite = Schema.Struct({ name: Schema.String, definition: Schema.String })
type Suite = typeof Suite.Type

const Results = Schema.Record(Schema.String, ChecksOutcome)
type Results = typeof Results.Type

const AttemptRow = Schema.Struct({
  session_id: SessionId,
  project_id: ProjectId,
  title: Schema.String,
  group_id: Schema.NullOr(Schema.String),
  kind: AttemptKind,
  provider: AgentProvider,
  requested_model: Schema.NullOr(Schema.String),
  model: Schema.NullOr(Schema.String),
  effort: Schema.NullOr(ReasoningEffort),
  category: TaskCategory,
  category_edited: Schema.Number,
  required_json: Schema.fromJsonString(Schema.Array(Suite)),
  submitted_at: Schema.String,
  turn_ended_at: Schema.NullOr(Schema.String),
  next_at: Schema.NullOr(Schema.String),
  moved_at: Schema.NullOr(Schema.String),
  first_fingerprint: Schema.NullOr(Schema.String),
  first_results_json: Schema.fromJsonString(Results),
  first_at: Schema.NullOr(Schema.String),
  verified_at: Schema.NullOr(Schema.String),
  waiting_ms: Schema.Number,
  excluded: Schema.Number,
})
type AttemptRow = typeof AttemptRow.Type

export interface EvaluatedRun {
  readonly startedAt: string
  readonly endedAt: string
  readonly before: CheckRevision | null
  readonly after: CheckRevision | null
  readonly suites: ReadonlyArray<Suite>
  readonly results: ReadonlyArray<Pick<ChecksResult, "suite" | "outcome">>
}

export interface Evaluation {
  readonly fingerprint: string | null
  readonly results: Results
  readonly firstAt: string | null
  readonly verifiedAt: string | null
}

/**
 * Adds runs to what is known of an attempt. The first evaluation stays with the revision it began
 * on: a later run fills in suites that did not run yet, and never replaces an outcome.
 */
export const foldEvaluation = (
  known: Evaluation,
  runs: ReadonlyArray<EvaluatedRun>,
  required: ReadonlyArray<Suite>,
  options: { readonly nextAt: string | null; readonly movedAt: string | null },
): Evaluation => {
  let { fingerprint, firstAt, verifiedAt } = known
  let results: Results = known.results
  const complete = (of: Results) =>
    required.length > 0 &&
    required.every((suite) => of[suite.name] === "passed" || of[suite.name] === "failed")
  const latest = new Map<string, Results>()
  for (const run of runs) {
    // A run that changed the files, or whose files nobody could read, says nothing sure.
    if (run.before === null || run.before.fingerprint !== run.after?.fingerprint) continue
    const own: Record<string, ChecksOutcome> = {}
    run.results.forEach((result, index) => {
      const suite = run.suites[index]
      const wanted = required.find((each) => each.name === suite?.name)
      if (wanted !== undefined && wanted.definition === suite?.definition) {
        own[wanted.name] = result.outcome
      }
    })
    if (Object.keys(own).length === 0) continue
    const at = run.before.fingerprint
    const inTime = options.nextAt === null || run.startedAt <= options.nextAt
    if (inTime && (fingerprint === null || fingerprint === at) && !complete(results)) {
      fingerprint = at
      results = { ...own, ...results }
      if (complete(results)) firstAt = run.endedAt
    }
    const seen = { ...latest.get(at), ...own }
    latest.set(at, seen)
    if (
      verifiedAt === null &&
      (options.movedAt === null || run.startedAt <= options.movedAt) &&
      complete(seen) &&
      required.every((suite) => seen[suite.name] === "passed")
    ) {
      verifiedAt = run.endedAt
    }
  }
  return { fingerprint, results, firstAt, verifiedAt }
}

export const firstEvaluationOf = (
  required: ReadonlyArray<Suite>,
  results: Results,
  settled: boolean,
): FirstEvaluation => {
  const outcomes = required.map((suite) => results[suite.name])
  if (
    required.length > 0 &&
    outcomes.every((outcome) => outcome === "passed" || outcome === "failed")
  ) {
    return outcomes.includes("failed") ? "failed" : "passed"
  }
  return settled || outcomes.some((outcome) => outcome !== undefined) ? "incomplete" : "pending"
}

export class OutcomeService extends Context.Service<
  OutcomeService,
  {
    /** A message reached the agent: the first one starts the attempt. */
    readonly submitted: (session: Session, text: string) => Effect.Effect<void>
    readonly turnEnded: (session: Session, model: string | null) => Effect.Effect<void>
    /** Another provider, model or effort takes over. */
    readonly moved: (sessionId: string) => Effect.Effect<void>
    readonly combined: (sessionId: string) => Effect.Effect<void>
    /** `accepted` are runs of the agent that stand as the checks of what it handed in. */
    readonly evaluated: (sessionId: string, accepted?: ReadonlyArray<string>) => Effect.Effect<void>
    readonly history: Effect.Effect<OutcomeHistory>
    readonly setCategory: (sessionId: string, category: TaskCategory) => Effect.Effect<void>
    readonly setExcluded: (
      sessionIds: ReadonlyArray<string>,
      excluded: boolean,
    ) => Effect.Effect<void>
    readonly markUndone: (
      groupId: string,
      undone: boolean,
    ) => Effect.Effect<void, CompareUnavailable>
    readonly reset: Effect.Effect<void>
  }
>()("humanity/OutcomeService") {
  static readonly layer = Layer.effect(
    OutcomeService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const projects = yield* ProjectService
      const preferences = yield* PreferencesService
      const collects = Effect.gen(function* () {
        return (yield* preferences.workflow).outcomes && (yield* preferences.models).collect
      })
      const sessions = yield* SessionRepo

      const find = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: AttemptRow,
        execute: (id) => sql`SELECT * FROM attempts WHERE session_id = ${id}`,
      })

      // Statistics never get in the way of the work they describe.
      const quietly = <E>(what: string, effect: Effect.Effect<void, E>) =>
        effect.pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning(`could not record ${what}`, { cause: String(cause) }),
          ),
        )

      const groupSuites = (groupId: string) =>
        Effect.gen(function* () {
          const [row] = yield* sql<{ readonly suites_json: string }>`
            SELECT suites_json FROM arena_groups WHERE group_id = ${groupId}
          `
          if (row === undefined) return []
          return yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Array(Suite)))(
            row.suites_json,
          )
        })

      const requiredFor = (session: Session) =>
        Effect.gen(function* () {
          const frozen = session.groupId == null ? [] : yield* groupSuites(session.groupId)
          if (frozen.length > 0) return frozen
          const settings = effectiveSettingsOf(yield* projects.get(session.projectId))
          const suites = checkSuitesOf(settings)
          const automatic = settings.autoVerify ? suites.filter((suite) => suite.autoRun) : []
          return (automatic.length > 0 ? automatic : suites).map((suite: CheckSuite) => ({
            name: suite.name,
            definition: definitionOf(suite.command),
          }))
        })

      const submitted = (session: Session, text: string) =>
        quietly(
          "an attempt",
          Effect.gen(function* () {
            if (isNoProject(session.projectId)) return
            const at = yield* now
            const known = yield* find(session.id)
            if (Option.isSome(known)) {
              if (known.value.turn_ended_at !== null && known.value.next_at === null) {
                yield* sql`UPDATE attempts SET next_at = ${at} WHERE session_id = ${session.id}`
              }
              return
            }
            if (!(yield* collects)) return
            const earlier = yield* sql`
              SELECT 1 FROM messages WHERE session_id = ${session.id} AND role = 'result' LIMIT 1
            `
            // A thread that began before Humanity kept outcomes has no first try to measure.
            const kind: AttemptKind =
              session.origin === "claude-code"
                ? "imported"
                : session.relation === "forked"
                  ? "forked"
                  : "single"
            if (earlier.length > 0 && kind === "single") return
            yield* sql`INSERT INTO attempts ${sql.insert({
              session_id: session.id,
              project_id: session.projectId,
              title: session.title,
              group_id: session.groupId ?? null,
              kind,
              provider: session.provider,
              requested_model: session.model,
              effort: session.effort,
              category: guessTaskCategory(text),
              required_json: JSON.stringify(yield* requiredFor(session)),
              submitted_at: at,
            })} ON CONFLICT (session_id) DO NOTHING`
          }),
        )

      const turnEnded = (session: Session, model: string | null) =>
        quietly(
          "the end of a turn",
          Effect.gen(function* () {
            yield* sql`
              UPDATE attempts SET
                kind = CASE WHEN kind = 'single' AND model IS NOT NULL AND model <> ${model}
                  AND first_at IS NULL THEN 'mixed' ELSE kind END,
                model = COALESCE(model, ${model}),
                turn_ended_at = COALESCE(turn_ended_at, ${yield* now}),
                title = ${session.title}
              WHERE session_id = ${session.id}
            `
          }),
        )

      const moved = (sessionId: string) =>
        quietly(
          "a handoff",
          Effect.gen(function* () {
            yield* sql`
              UPDATE attempts SET
                kind = CASE WHEN kind = 'single' AND first_at IS NULL THEN 'mixed' ELSE kind END,
                moved_at = COALESCE(moved_at, ${yield* now})
              WHERE session_id = ${sessionId}
            `
          }),
        )

      const findRuns = SqlSchema.findAll({
        Request: Schema.Struct({ sessionId: Schema.String, accepted: Schema.String }),
        Result: Schema.Struct({
          started_at: Schema.String,
          ended_at: Schema.String,
          revision_json: Schema.NullOr(Schema.fromJsonString(CheckRevision)),
          final_revision_json: Schema.NullOr(Schema.fromJsonString(CheckRevision)),
          suites_json: Schema.fromJsonString(Schema.Array(Suite)),
          results_json: Schema.fromJsonString(Schema.Array(ChecksResult)),
        }),
        // A check the agent ran is part of its work, not a verdict on what it handed in, unless
        // nothing changed since.
        execute: ({ sessionId, accepted }) => sql`
          SELECT started_at, ended_at, revision_json, final_revision_json, suites_json, results_json
          FROM check_runs
          WHERE session_id = ${sessionId} AND ended_at IS NOT NULL
            AND (trigger <> 'agent' OR id IN (SELECT value FROM json_each(${accepted})))
          ORDER BY rowid
        `,
      })

      const findArenaRun = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Schema.Struct({
          started_at: Schema.String,
          ended_at: Schema.String,
          comparability: ArenaComparability,
          revision_json: Schema.NullOr(Schema.fromJsonString(CheckRevision)),
          final_revision_json: Schema.NullOr(Schema.fromJsonString(CheckRevision)),
          results_json: Schema.fromJsonString(Schema.Array(ChecksResult)),
        }),
        execute: (sessionId) => sql`
          SELECT started_at, ended_at, comparability, revision_json, final_revision_json, results_json
          FROM arena_evaluations
          WHERE session_id = ${sessionId} AND state = 'completed'
            AND started_at IS NOT NULL AND ended_at IS NOT NULL
        `,
      })

      const runsOf = (attempt: AttemptRow, accepted: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const frozen = attempt.group_id === null ? [] : yield* groupSuites(attempt.group_id)
          if (frozen.length === 0) {
            const runs = yield* findRuns({
              sessionId: attempt.session_id,
              accepted: JSON.stringify(accepted),
            })
            return runs.map((row): EvaluatedRun => ({
              startedAt: row.started_at,
              endedAt: row.ended_at,
              before: row.revision_json,
              after: row.final_revision_json,
              suites: row.suites_json,
              results: row.results_json,
            }))
          }
          const run = yield* findArenaRun(attempt.session_id)
          return Option.isNone(run) || run.value.comparability !== "comparable"
            ? []
            : [
                {
                  startedAt: run.value.started_at,
                  endedAt: run.value.ended_at,
                  before: run.value.revision_json,
                  after: run.value.final_revision_json,
                  suites: frozen,
                  results: run.value.results_json,
                } satisfies EvaluatedRun,
              ]
        })

      const evaluated = (sessionId: string, accepted: ReadonlyArray<string> = []) =>
        quietly(
          "an evaluation",
          Effect.gen(function* () {
            const found = yield* find(sessionId)
            if (Option.isNone(found)) return
            const attempt = found.value
            if (attempt.first_at !== null && attempt.verified_at !== null) return
            const next = foldEvaluation(
              {
                fingerprint: attempt.first_fingerprint,
                results: attempt.first_results_json,
                firstAt: attempt.first_at,
                verifiedAt: attempt.verified_at,
              },
              yield* runsOf(attempt, accepted),
              attempt.required_json,
              { nextAt: attempt.next_at, movedAt: attempt.moved_at },
            )
            const waiting =
              next.verifiedAt !== null && attempt.verified_at === null
                ? (yield* sessions.timeSpent(sessionId, next.verifiedAt)).waitingMs
                : attempt.waiting_ms
            yield* sql`
              UPDATE attempts SET first_fingerprint = ${next.fingerprint},
                first_results_json = ${JSON.stringify(next.results)}, first_at = ${next.firstAt},
                verified_at = ${next.verifiedAt}, waiting_ms = ${waiting}
              WHERE session_id = ${sessionId}
            `
          }),
        )

      const findAll = SqlSchema.findAll({
        Request: Schema.Void,
        Result: Schema.Struct({
          ...AttemptRow.fields,
          tokens: Schema.Number,
          cost_usd: Schema.NullOr(Schema.Number),
        }),
        // One turn without a price leaves the whole attempt without one.
        execute: () => sql`
          SELECT a.*, COALESCE(u.tokens, 0) AS tokens, u.cost_usd
          FROM attempts a LEFT JOIN (
            SELECT session_id, SUM(input_tokens + output_tokens) AS tokens,
              CASE WHEN COUNT(*) = COUNT(cost_usd) THEN SUM(cost_usd) END AS cost_usd
            FROM turn_usage GROUP BY session_id
          ) u ON u.session_id = a.session_id
          ORDER BY a.submitted_at DESC
        `,
      })

      const findGroups = SqlSchema.findAll({
        Request: Schema.Void,
        Result: Schema.Struct({
          group_id: Schema.String,
          decision_json: Schema.NullOr(Schema.fromJsonString(ArenaDecision)),
          undone_at: Schema.NullOr(Schema.String),
        }),
        execute: () => sql`
          SELECT group_id, decision_json, undone_at FROM arena_groups
          WHERE group_id IN (SELECT group_id FROM attempts)
        `,
      })

      const history = Effect.gen(function* () {
        const attempts = (yield* findAll()).map((row): Attempt => ({
          sessionId: row.session_id,
          projectId: row.project_id,
          title: row.title,
          groupId: row.group_id,
          kind: row.kind,
          provider: row.provider,
          model: row.model ?? row.requested_model,
          requested: row.requested_model,
          effort: row.effort,
          category: row.category,
          categoryEdited: row.category_edited === 1,
          submittedAt: row.submitted_at,
          first: firstEvaluationOf(
            row.required_json,
            row.first_results_json,
            row.next_at !== null || (row.required_json.length === 0 && row.turn_ended_at !== null),
          ),
          firstAt: row.first_at,
          verifiedAt: row.verified_at,
          waitingMs: row.waiting_ms,
          tokens: row.tokens,
          costUsd: row.cost_usd,
          excluded: row.excluded === 1,
        }))
        const selections = (yield* findGroups()).map((group): Selection => {
          const decision = group.decision_json
          return {
            groupId: group.group_id,
            state:
              decision === null
                ? "undecided"
                : group.undone_at !== null
                  ? "undone"
                  : decision.kind === "combined"
                    ? "combined"
                    : "single",
            sessionId: decision?.sessionId ?? null,
            decidedAt: decision?.decidedAt ?? null,
            completed: attempts
              .filter(
                (attempt) =>
                  attempt.groupId === group.group_id &&
                  (attempt.first === "passed" || attempt.first === "failed"),
              )
              .map((attempt) => attempt.sessionId),
          }
        })
        return { attempts, selections }
      }).pipe(Effect.orDie)

      return OutcomeService.of({
        submitted,
        turnEnded,
        moved,
        combined: (sessionId) =>
          quietly(
            "a combined patch",
            Effect.gen(function* () {
              const session = yield* sessions.get(sessionId)
              if (Option.isNone(session) || !(yield* collects)) return
              yield* sql`INSERT INTO attempts ${sql.insert({
                session_id: sessionId,
                project_id: session.value.projectId,
                title: session.value.title,
                group_id: session.value.groupId ?? null,
                kind: "combined",
                provider: session.value.provider,
                requested_model: session.value.model,
                effort: session.value.effort,
                category: "other",
                required_json: JSON.stringify(yield* requiredFor(session.value)),
                submitted_at: yield* now,
              })} ON CONFLICT (session_id) DO UPDATE SET kind = 'combined'`
            }),
          ),
        evaluated,
        history,
        setCategory: (sessionId, category) =>
          sql`
            UPDATE attempts SET category = ${category}, category_edited = 1
            WHERE session_id = ${sessionId}
          `.pipe(Effect.asVoid, Effect.orDie),
        setExcluded: (sessionIds, excluded) =>
          sessionIds.length === 0
            ? Effect.void
            : sql`
                UPDATE attempts SET excluded = ${excluded ? 1 : 0}
                WHERE ${sql.in("session_id", sessionIds)}
              `.pipe(Effect.asVoid, Effect.orDie),
        markUndone: (groupId, undone) =>
          Effect.gen(function* () {
            const at = undone ? yield* now : null
            const changed = yield* sql`
              UPDATE arena_groups SET undone_at = ${at}
              WHERE group_id = ${groupId} AND decision_json IS NOT NULL RETURNING group_id
            `.pipe(Effect.orDie)
            if (changed.length === 0) {
              return yield* new CompareUnavailable({
                reason: "Nothing was chosen in this comparison yet.",
              })
            }
          }),
        reset: sql`DELETE FROM attempts`.pipe(Effect.asVoid, Effect.orDie),
      })
    }),
  )
}
