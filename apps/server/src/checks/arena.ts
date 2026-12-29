import {
  type ArenaApplyPreview,
  type ArenaApplyResult,
  type ArenaBaseline,
  type ArenaCandidateEvaluation,
  type ArenaCombinePick,
  ArenaComparability,
  ArenaDecision,
  ArenaEvaluationState,
  type ArenaInfo,
  type ArenaSuiteComparison,
  type ArenaSuiteEvaluation,
  ArenaTamperedPath,
  CheckRevision,
  CHECKS_TIMEOUT_MS,
  ChecksResult,
  type CheckSuite,
  CompareUnavailable,
  effectiveSettingsOf,
  maskCommandSecrets,
  type Project,
  sensitiveMatcher,
  type Session,
  type ChecksOutcome,
} from "@humanity/contracts"
import { Clock, DateTime, Deferred, Effect, FileSystem, Schema } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { SqlClient, SqlSchema } from "effect/sql"
import { createHash, randomUUID } from "node:crypto"
import { copyFile, lstat, mkdir, realpath, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { isInsideDir, isSamePath } from "../paths.ts"
import { runProcess } from "../process.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { projectEnvironmentVariables } from "../services/projectEnvironment.ts"
import { GitService } from "../services/GitService.ts"
import { setupCommand } from "../services/sessionHelpers.ts"
import { runSuiteInProcess } from "../services/sessionScripts.ts"
import { copyIgnoredFiles, removeOnceFree } from "../services/worktreeLifecycle.ts"
import { checkRevision } from "./revision.ts"

const now = Effect.map(DateTime.now, DateTime.formatIso)
const suiteDefinitionHash = (command: string) => createHash("sha256").update(command).digest("hex")

const TEST_PATH_PATTERNS = [
  /(^|\/)(__tests__|tests?|specs?)\//i,
  /\.(test|spec)\.[^./]+$/i,
  /(_test|_spec)\.[^./]+$/i,
  /(^|\/)test_[^/]+$/i,
]

const HARNESS_PATH_PATTERNS = [
  /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|vitest\.config\.[^/]+|jest\.config\.[^/]+|playwright\.config\.[^/]+|tsconfig(\.[^/]+)?\.json|eslint\.config\.[^/]+|\.eslintrc(\.[^/]+)?|Makefile|pyproject\.toml|pytest\.ini|setup\.cfg|tox\.ini|Cargo\.toml|go\.mod)$/i,
  /(^|\/)\.github\/workflows\//i,
]

export const classifyTamperedPath = (path: string): "test" | "harness" | null => {
  const normalized = path.replaceAll("\\", "/").replace(/^\.\//, "")
  if (TEST_PATH_PATTERNS.some((pattern) => pattern.test(normalized))) return "test"
  if (HARNESS_PATH_PATTERNS.some((pattern) => pattern.test(normalized))) return "harness"
  return null
}

export const compareSuiteOutcome = (
  baseline: ChecksOutcome | null,
  candidate: ChecksResult | null,
  comparable: boolean,
): ArenaSuiteComparison => {
  if (!comparable) return "incomparable"
  if (candidate === null) return "pending"
  if (candidate.outcome === "timeout") return "timeout"
  if (candidate.outcome === "untracked") return "untracked"
  if (baseline === "passed" && candidate.outcome === "passed") return "passed"
  if (baseline === "failed" && candidate.outcome === "passed") return "fixed"
  if (baseline === "passed" && candidate.outcome === "failed") return "regressed"
  if (baseline === "failed" && candidate.outcome === "failed") return "preexisting"
  return candidate.outcome === "passed" ? "passed" : "failed"
}

const FrozenSuite = Schema.Struct({
  name: Schema.String,
  command: Schema.String,
  definition: Schema.String,
})
type FrozenSuite = typeof FrozenSuite.Type

const BaselineState = Schema.Literals(["idle", "running", "completed", "failed", "interrupted"])

const GroupRow = Schema.Struct({
  group_id: Schema.String,
  project_id: Schema.String,
  base_commit: Schema.String,
  base_branch: Schema.NullOr(Schema.String),
  prompt: Schema.String,
  suites_json: Schema.fromJsonString(Schema.Array(FrozenSuite)),
  baseline_state: BaselineState,
  baseline_started_at: Schema.NullOr(Schema.String),
  baseline_ended_at: Schema.NullOr(Schema.String),
  baseline_results_json: Schema.fromJsonString(Schema.Array(ChecksResult)),
  baseline_error: Schema.NullOr(Schema.String),
  decision_json: Schema.NullOr(Schema.fromJsonString(ArenaDecision)),
  created_at: Schema.String,
})
type GroupRow = typeof GroupRow.Type

const EvalRow = Schema.Struct({
  session_id: Schema.String,
  group_id: Schema.String,
  state: ArenaEvaluationState,
  comparability: ArenaComparability,
  comparability_note: Schema.NullOr(Schema.String),
  revision_json: Schema.NullOr(Schema.fromJsonString(CheckRevision)),
  final_revision_json: Schema.NullOr(Schema.fromJsonString(CheckRevision)),
  baseline_tests_preserved: Schema.Number,
  tampered_paths_json: Schema.fromJsonString(Schema.Array(ArenaTamperedPath)),
  started_at: Schema.NullOr(Schema.String),
  ended_at: Schema.NullOr(Schema.String),
  results_json: Schema.fromJsonString(Schema.Array(ChecksResult)),
  error: Schema.NullOr(Schema.String),
})
type EvalRow = typeof EvalRow.Type

const maskedEvidence = (result: ChecksResult): ChecksResult => ({
  ...result,
  command: maskCommandSecrets(result.command),
  output: maskCommandSecrets(result.output).slice(-2048),
})

const evalFreshness = (
  row: EvalRow,
  current: CheckRevision | null,
): ArenaCandidateEvaluation["freshness"] => {
  const start = row.revision_json
  const end = row.final_revision_json
  if (!start || !end || !current) return "unknown"
  return start.fingerprint === end.fingerprint && start.fingerprint === current.fingerprint
    ? "current"
    : "outdated"
}

interface CandidateChange {
  readonly path: string
  readonly status: "A" | "M" | "D"
}

const parseNameStatusZ = (output: string): ReadonlyArray<CandidateChange> => {
  const tokens = output.split("\0")
  const changes: Array<CandidateChange> = []
  for (let i = 0; i < tokens.length - 1;) {
    const code = tokens[i] ?? ""
    if (code === "") {
      i++
      continue
    }
    const kind = code[0]
    const file = tokens[i + 1] ?? ""
    i += 2
    if (file === "") continue
    if (kind === "D") changes.push({ path: file, status: "D" })
    else if (kind === "A") changes.push({ path: file, status: "A" })
    else changes.push({ path: file, status: "M" })
  }
  return changes
}

export const computeArenaDifferences = (options: {
  readonly sessions: ReadonlyArray<Session>
  readonly frozenSuites: ReadonlyArray<FrozenSuite>
  readonly currentSuites: ReadonlyArray<CheckSuite>
  readonly extraUserMessages: ReadonlyMap<string, number>
  readonly setupNotes: ReadonlyMap<string, string>
}): ReadonlyArray<string> => {
  const notes: Array<string> = []
  const efforts = new Set(options.sessions.map((session) => session.effort ?? "default"))
  if (efforts.size > 1) {
    notes.push("Models used different reasoning effort settings.")
  }
  const modes = new Set(options.sessions.map((session) => session.autonomy))
  if (modes.size > 1) {
    notes.push("Runs used different permission modes.")
  }
  const diverged = [...options.extraUserMessages.entries()].filter(([, count]) => count > 0)
  if (diverged.length > 0) {
    const names = diverged.map(([id, count]) => {
      const session = options.sessions.find((item) => item.id === id)
      const label = session?.model ?? session?.provider ?? id
      return `${label} (+${count} follow-up)`
    })
    notes.push(`Supplied context differs: ${names.join(", ")}.`)
  }
  const setupIssues = [...options.setupNotes.values()]
  if (setupIssues.length > 0) {
    notes.push(...setupIssues)
  }
  const currentMap = new Map(
    options.currentSuites.map((suite) => [suite.name, suiteDefinitionHash(suite.command)]),
  )
  const changedSuites = options.frozenSuites.filter(
    (suite) => currentMap.get(suite.name) !== suite.definition,
  )
  if (changedSuites.length > 0) {
    notes.push(
      `Project check definitions changed after this Arena started (${changedSuites.map((s) => s.name).join(", ")}).`,
    )
  }
  return notes
}

export const makeArena = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const git = yield* GitService
  const fs = yield* FileSystem.FileSystem
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const config = yield* ServerConfig

  const runningBaselines = new Map<string, Deferred.Deferred<void>>()
  const runningCandidates = new Set<string>()

  const findGroup = SqlSchema.findOneOption({
    Request: Schema.String,
    Result: GroupRow,
    execute: (groupId) => sql`SELECT * FROM arena_groups WHERE group_id = ${groupId}`,
  })

  const findEvaluations = SqlSchema.findAll({
    Request: Schema.String,
    Result: EvalRow,
    execute: (groupId) => sql`SELECT * FROM arena_evaluations WHERE group_id = ${groupId}`,
  })

  const withTmpDir = <A, E>(fn: (dir: string) => Effect.Effect<A, E>) =>
    Effect.suspend(() => {
      const dir = join(config.home, "arena-tmp", randomUUID())
      return Effect.tryPromise(() => mkdir(dir, { recursive: true })).pipe(
        Effect.orDie,
        Effect.andThen(fn(dir)),
        Effect.ensuring(
          Effect.tryPromise(() => rm(dir, { recursive: true, force: true })).pipe(Effect.ignore),
        ),
      )
    })

  const withDetachedWorktree = <A, E>(
    project: Project,
    baseCommit: string,
    tag: string,
    fn: (worktreePath: string) => Effect.Effect<A, E>,
  ) =>
    Effect.suspend(() => {
      const evalPath = join(
        config.worktreesDir,
        project.id,
        "arena-eval",
        `${tag}-${randomUUID().slice(0, 8)}`,
      )
      return Effect.gen(function* () {
        yield* Effect.tryPromise(() => mkdir(dirname(evalPath), { recursive: true })).pipe(
          Effect.mapError((cause) => `Could not prepare evaluation folder: ${String(cause)}`),
        )
        yield* git
          .exec(project.localPath, [
            "worktree",
            "add",
            "--quiet",
            "--detach",
            "--",
            evalPath,
            baseCommit,
          ])
          .pipe(
            Effect.mapError(
              (error) => `Could not create detached evaluation worktree: ${error.message}`,
            ),
          )
        const effective = effectiveSettingsOf(project)
        yield* copyIgnoredFiles(project.localPath, evalPath, effective.copyIgnoredFiles)
        const setup = setupCommand(effective.setupScript)
        if (setup !== undefined) {
          const env = yield* projectEnvironmentVariables(fs, config, project.id)
          const ran = yield* runProcess(
            spawner,
            ChildProcess.make(setup, [], {
              cwd: evalPath,
              shell: true,
              extendEnv: true,
              env: { ...env },
            }),
          ).pipe(
            Effect.timeoutOption(CHECKS_TIMEOUT_MS),
            Effect.mapError((error) => `Evaluation setup failed: ${String(error)}`),
          )
          if (ran._tag === "None") {
            return yield* Effect.fail("Evaluation setup timed out.")
          }
          if (ran.value.exitCode !== 0) {
            return yield* Effect.fail(
              `Evaluation setup failed with exit code ${ran.value.exitCode}.`,
            )
          }
        }
        return yield* fn(evalPath)
      }).pipe(
        Effect.ensuring(
          git.worktreeRemove(project.localPath, evalPath).pipe(
            Effect.catch(() => removeOnceFree(fs, evalPath)),
            Effect.ignore,
          ),
        ),
      )
    })

  const runFrozenSuites = (project: Project, cwd: string, suites: ReadonlyArray<FrozenSuite>) =>
    Effect.gen(function* () {
      const env = yield* projectEnvironmentVariables(fs, config, project.id)
      const results: Array<ChecksResult> = []
      for (const suite of suites) {
        const started = yield* Clock.currentTimeMillis
        const ran = yield* runSuiteInProcess(
          spawner,
          cwd,
          env,
          { name: suite.name, command: suite.command, autoRun: true },
          started,
        )
        results.push(maskedEvidence(ran))
      }
      return results
    })

  const candidateChanges = (worktreePath: string, baseCommit: string) =>
    Effect.gen(function* () {
      const trackedRaw = yield* git.exec(worktreePath, [
        "-c",
        "core.quotepath=false",
        "diff",
        "--name-status",
        "--no-renames",
        "-z",
        "--end-of-options",
        baseCommit,
      ])
      const untrackedRaw = yield* git.exec(worktreePath, [
        "-c",
        "core.quotepath=false",
        "ls-files",
        "--others",
        "--exclude-standard",
        "-z",
      ])
      const baselineRaw = yield* git.exec(worktreePath, [
        "-c",
        "core.quotepath=false",
        "ls-tree",
        "-r",
        "--name-only",
        "-z",
        baseCommit,
      ])
      const tracked = parseNameStatusZ(trackedRaw)
      const trackedPaths = new Set(tracked.map((item) => item.path))
      const untracked: ReadonlyArray<CandidateChange> = untrackedRaw
        .split("\0")
        .filter((path) => path !== "" && !trackedPaths.has(path))
        .map((path) => ({ path, status: "A" }))
      const baselinePaths = new Set(baselineRaw.split("\0").filter(Boolean))
      const all = [...tracked, ...untracked]
      const tampered: Array<ArenaTamperedPath> = []
      for (const change of all) {
        if (!baselinePaths.has(change.path)) continue
        const kind = classifyTamperedPath(change.path)
        if (kind === null) continue
        tampered.push({
          path: change.path,
          kind,
          change: change.status === "D" ? "deleted" : "modified",
        })
      }
      return { changes: all, tampered }
    })

  const syncPath = async (
    sourceRoot: string,
    targetRoot: string,
    relPath: string,
    deleted: boolean,
  ): Promise<void> => {
    const srcRootReal = await realpath(sourceRoot)
    const dstRootReal = await realpath(targetRoot)
    const normalized = relPath.replaceAll("\\", "/")
    if (normalized.split("/").includes(".git")) return
    const dst = resolve(dstRootReal, normalized)
    if (!isInsideDir(dstRootReal, dst)) return
    if (deleted) {
      await rm(dst, { force: true })
      return
    }
    const src = resolve(srcRootReal, normalized)
    if (!isInsideDir(srcRootReal, src)) return
    const info = await lstat(src).catch(() => undefined)
    if (info === undefined || !info.isFile()) return
    const srcReal = await realpath(src).catch(() => undefined)
    if (srcReal === undefined || !isSamePath(src, srcReal) || !isInsideDir(srcRootReal, srcReal)) {
      return
    }
    const parent = dirname(dst)
    await mkdir(parent, { recursive: true })
    const parentReal = await realpath(parent)
    if (parentReal !== dstRootReal && !isInsideDir(dstRootReal, parentReal)) return
    await copyFile(srcReal, dst)
  }

  const initGroup = (options: {
    readonly groupId: string
    readonly project: Project
    readonly baseCommit: string
    readonly baseBranch: string | null
    readonly prompt: string
    readonly suites: ReadonlyArray<CheckSuite>
  }) =>
    Effect.gen(function* () {
      const frozen: ReadonlyArray<FrozenSuite> = options.suites.map((suite) => ({
        name: suite.name,
        command: suite.command,
        definition: suiteDefinitionHash(suite.command),
      }))
      yield* sql`
        INSERT INTO arena_groups (
          group_id, project_id, base_commit, base_branch, prompt, suites_json,
          baseline_state, created_at
        ) VALUES (
          ${options.groupId}, ${options.project.id}, ${options.baseCommit},
          ${options.baseBranch}, ${options.prompt}, ${JSON.stringify(frozen)},
          'idle', ${yield* now}
        )
        ON CONFLICT(group_id) DO NOTHING
      `
    }).pipe(Effect.orDie)

  const ensureGroup = (options: {
    readonly groupId: string
    readonly project: Project
    readonly baseCommit: string
    readonly baseBranch: string | null
    readonly prompt: string
    readonly suites: ReadonlyArray<CheckSuite>
  }) =>
    Effect.gen(function* () {
      const existing = yield* findGroup(options.groupId).pipe(Effect.orDie)
      if (existing._tag === "Some") return existing.value
      yield* initGroup(options)
      const created = yield* findGroup(options.groupId).pipe(Effect.orDie)
      if (created._tag === "None") {
        return yield* Effect.die("Arena group row could not be created")
      }
      return created.value
    })

  const syncSuitesIfEmpty = (groupId: string, suites: ReadonlyArray<CheckSuite>) =>
    Effect.gen(function* () {
      if (suites.length === 0) return
      const existing = yield* findGroup(groupId).pipe(Effect.orDie)
      if (existing._tag === "None" || existing.value.suites_json.length > 0) return
      const frozen: ReadonlyArray<FrozenSuite> = suites.map((suite) => ({
        name: suite.name,
        command: suite.command,
        definition: suiteDefinitionHash(suite.command),
      }))
      yield* sql`
        UPDATE arena_groups
        SET suites_json = ${JSON.stringify(frozen)}, baseline_state = 'idle'
        WHERE group_id = ${groupId}
      `.pipe(Effect.orDie)
    })

  const runBaseline = (groupId: string, project: Project, force = false) =>
    Effect.gen(function* () {
      const inflight = runningBaselines.get(groupId)
      if (inflight !== undefined) {
        yield* Deferred.await(inflight)
        return
      }
      const rowOpt = yield* findGroup(groupId).pipe(Effect.orDie)
      if (rowOpt._tag === "None") return
      const row = rowOpt.value
      if (row.suites_json.length === 0) return
      if (!force && row.baseline_state === "completed") return

      const gate = yield* Deferred.make<void>()
      runningBaselines.set(groupId, gate)
      yield* Effect.gen(function* () {
        const startedAt = yield* now
        yield* sql`
          UPDATE arena_groups
          SET baseline_state = 'running', baseline_started_at = ${startedAt},
              baseline_ended_at = NULL, baseline_error = NULL, baseline_results_json = '[]'
          WHERE group_id = ${groupId}
        `.pipe(Effect.orDie)

        const outcome = yield* withDetachedWorktree(
          project,
          row.base_commit,
          `base-${groupId.slice(0, 8)}`,
          (worktreePath) => runFrozenSuites(project, worktreePath, row.suites_json),
        ).pipe(
          Effect.map((results) => ({ ok: true as const, results })),
          Effect.catch((error) => Effect.succeed({ ok: false as const, error: String(error) })),
        )

        const endedAt = yield* now
        if (outcome.ok) {
          yield* sql`
            UPDATE arena_groups
            SET baseline_state = 'completed', baseline_ended_at = ${endedAt},
                baseline_results_json = ${JSON.stringify(outcome.results)}, baseline_error = NULL
            WHERE group_id = ${groupId}
          `.pipe(Effect.orDie)
        } else {
          yield* sql`
            UPDATE arena_groups
            SET baseline_state = 'failed', baseline_ended_at = ${endedAt},
                baseline_error = ${outcome.error}
            WHERE group_id = ${groupId}
          `.pipe(Effect.orDie)
        }
      }).pipe(
        Effect.ensuring(
          Effect.gen(function* () {
            runningBaselines.delete(groupId)
            yield* Deferred.succeed(gate, undefined)
          }),
        ),
      )
    })

  const upsertEval = (row: {
    readonly sessionId: string
    readonly groupId: string
    readonly state: ArenaEvaluationState
    readonly comparability: ArenaComparability
    readonly comparabilityNote: string | null
    readonly revision: CheckRevision | null
    readonly finalRevision: CheckRevision | null
    readonly baselineTestsPreserved: boolean
    readonly tamperedPaths: ReadonlyArray<ArenaTamperedPath>
    readonly startedAt: string | null
    readonly endedAt: string | null
    readonly results: ReadonlyArray<ChecksResult>
    readonly error: string | null
  }) =>
    sql`
      INSERT INTO arena_evaluations (
        session_id, group_id, state, comparability, comparability_note,
        revision_json, final_revision_json, baseline_tests_preserved,
        tampered_paths_json, started_at, ended_at, results_json, error
      ) VALUES (
        ${row.sessionId}, ${row.groupId}, ${row.state}, ${row.comparability},
        ${row.comparabilityNote},
        ${row.revision === null ? null : JSON.stringify(row.revision)},
        ${row.finalRevision === null ? null : JSON.stringify(row.finalRevision)},
        ${row.baselineTestsPreserved ? 1 : 0},
        ${JSON.stringify(row.tamperedPaths)},
        ${row.startedAt}, ${row.endedAt}, ${JSON.stringify(row.results)}, ${row.error}
      )
      ON CONFLICT(session_id) DO UPDATE SET
        state = excluded.state,
        comparability = excluded.comparability,
        comparability_note = excluded.comparability_note,
        revision_json = excluded.revision_json,
        final_revision_json = excluded.final_revision_json,
        baseline_tests_preserved = excluded.baseline_tests_preserved,
        tampered_paths_json = excluded.tampered_paths_json,
        started_at = excluded.started_at,
        ended_at = excluded.ended_at,
        results_json = excluded.results_json,
        error = excluded.error
    `.pipe(Effect.orDie)

  const evaluateCandidate = (
    groupId: string,
    session: Session,
    project: Project,
    patterns: ReadonlyArray<string>,
  ) =>
    Effect.gen(function* () {
      if (runningCandidates.has(session.id)) return
      const groupOpt = yield* findGroup(groupId).pipe(Effect.orDie)
      if (groupOpt._tag === "None") return
      const group = groupOpt.value
      if (group.suites_json.length === 0) return

      runningCandidates.add(session.id)
      yield* Effect.gen(function* () {
        yield* runBaseline(groupId, project)
        const startedAt = yield* now

        if (session.status === "error" || session.status === "interrupted") {
          const detected = yield* candidateChanges(session.worktreePath, group.base_commit).pipe(
            Effect.orElseSucceed(() => ({ changes: [], tampered: [] as Array<ArenaTamperedPath> })),
          )
          yield* upsertEval({
            sessionId: session.id,
            groupId,
            state: "skipped",
            comparability: "incomplete",
            comparabilityNote:
              session.status === "error"
                ? "Stopped with an error before completing."
                : "Interrupted before completing.",
            revision: null,
            finalRevision: null,
            baselineTestsPreserved: false,
            tamperedPaths: detected.tampered,
            startedAt,
            endedAt: yield* now,
            results: [],
            error: null,
          })
          return
        }

        if (session.status === "ended") return

        const ancestor = yield* git
          .execResult(session.worktreePath, [
            "merge-base",
            "--is-ancestor",
            "--end-of-options",
            group.base_commit,
            "HEAD",
          ])
          .pipe(Effect.orElseSucceed(() => ({ stdout: "", stderr: "", exitCode: 1 })))

        if (ancestor.exitCode !== 0) {
          yield* upsertEval({
            sessionId: session.id,
            groupId,
            state: "completed",
            comparability: "incomparable",
            comparabilityNote:
              "Candidate branch no longer descends from the Arena starting commit.",
            revision: null,
            finalRevision: null,
            baselineTestsPreserved: false,
            tamperedPaths: [],
            startedAt,
            endedAt: yield* now,
            results: [],
            error: null,
          })
          return
        }

        const before = yield* checkRevision(git, session.worktreePath, patterns)
        const detected = yield* candidateChanges(session.worktreePath, group.base_commit).pipe(
          Effect.orElseSucceed(() => ({
            changes: [] as ReadonlyArray<CandidateChange>,
            tampered: [] as Array<ArenaTamperedPath>,
          })),
        )
        const tamperedSet = new Set(detected.tampered.map((item) => item.path))
        const sensitive = sensitiveMatcher(patterns)

        yield* upsertEval({
          sessionId: session.id,
          groupId,
          state: "running",
          comparability: "comparable",
          comparabilityNote: null,
          revision: before,
          finalRevision: null,
          baselineTestsPreserved: true,
          tamperedPaths: detected.tampered,
          startedAt,
          endedAt: null,
          results: [],
          error: null,
        })

        const outcome =
          detected.tampered.length === 0
            ? yield* runFrozenSuites(project, session.worktreePath, group.suites_json).pipe(
                Effect.map((results) => ({ ok: true as const, results })),
                Effect.catch((error) =>
                  Effect.succeed({ ok: false as const, error: String(error) }),
                ),
              )
            : yield* withDetachedWorktree(
                project,
                group.base_commit,
                `cand-${session.id.slice(0, 8)}`,
                (evalPath) =>
                  Effect.gen(function* () {
                    for (const change of detected.changes) {
                      if (tamperedSet.has(change.path) || sensitive(change.path)) continue
                      yield* Effect.tryPromise(() =>
                        syncPath(
                          session.worktreePath,
                          evalPath,
                          change.path,
                          change.status === "D",
                        ),
                      ).pipe(
                        Effect.mapError(
                          (cause) =>
                            `Could not stage candidate file ${change.path}: ${String(cause)}`,
                        ),
                      )
                    }
                    return yield* runFrozenSuites(project, evalPath, group.suites_json)
                  }),
              ).pipe(
                Effect.map((results) => ({ ok: true as const, results })),
                Effect.catch((error) =>
                  Effect.succeed({ ok: false as const, error: String(error) }),
                ),
              )

        const after = yield* checkRevision(git, session.worktreePath, patterns)
        const endedAt = yield* now
        const freshGroup = yield* findGroup(groupId).pipe(Effect.orDie)
        const baselineOk =
          freshGroup._tag === "Some" && freshGroup.value.baseline_state === "completed"

        if (!outcome.ok) {
          yield* upsertEval({
            sessionId: session.id,
            groupId,
            state: "completed",
            comparability: "incomparable",
            comparabilityNote: outcome.error,
            revision: before,
            finalRevision: after,
            baselineTestsPreserved: true,
            tamperedPaths: detected.tampered,
            startedAt,
            endedAt,
            results: [],
            error: outcome.error,
          })
          return
        }

        const comparability: ArenaComparability = baselineOk ? "comparable" : "incomparable"
        const comparabilityNote = !baselineOk
          ? "Baseline verification did not complete, so regressions could not be established."
          : detected.tampered.length > 0
            ? "Evaluated against the preserved baseline tests."
            : null

        yield* upsertEval({
          sessionId: session.id,
          groupId,
          state: "completed",
          comparability,
          comparabilityNote,
          revision: before,
          finalRevision: after,
          baselineTestsPreserved: true,
          tamperedPaths: detected.tampered,
          startedAt,
          endedAt,
          results: outcome.results,
          error: null,
        })
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            runningCandidates.delete(session.id)
          }),
        ),
      )
    })

  const buildPatch = (worktreePath: string, baseCommit: string, tmpDir: string) =>
    Effect.gen(function* () {
      const tempIndex = join(tmpDir, "index")
      const env = { GIT_INDEX_FILE: tempIndex }
      const readTree = yield* git.execResult(worktreePath, ["read-tree", baseCommit], env)
      if (readTree.exitCode !== 0) {
        return yield* new CompareUnavailable({
          reason: `Could not read base commit ${baseCommit.slice(0, 8)}: ${readTree.stderr.trim()}`,
        })
      }
      const staged = yield* git.execResult(worktreePath, ["add", "--all"], env)
      if (staged.exitCode !== 0) {
        return yield* new CompareUnavailable({
          reason: `Could not collect candidate changes: ${staged.stderr.trim()}`,
        })
      }
      const diffed = yield* git.execResult(
        worktreePath,
        [
          "-c",
          "core.quotepath=false",
          "diff",
          "--cached",
          "--binary",
          "--full-index",
          "--no-color",
          "--no-ext-diff",
          "--end-of-options",
          baseCommit,
        ],
        env,
      )
      if (diffed.exitCode !== 0) {
        return yield* new CompareUnavailable({
          reason: `Could not build patch for candidate: ${diffed.stderr.trim()}`,
        })
      }
      const patchFile = join(tmpDir, "candidate.patch")
      yield* Effect.tryPromise(() => writeFile(patchFile, diffed.stdout, "utf8")).pipe(
        Effect.mapError(
          (cause) => new CompareUnavailable({ reason: `Could not write patch: ${String(cause)}` }),
        ),
      )
      return { patch: diffed.stdout, patchFile }
    }).pipe(
      Effect.mapError((error) =>
        error._tag === "CompareUnavailable"
          ? error
          : new CompareUnavailable({ reason: error.message }),
      ),
    )

  const previewApply = (groupId: string, session: Session, project: Project, baseCommit: string) =>
    withTmpDir((tmpDir) =>
      Effect.gen(function* () {
        const groupOpt = yield* findGroup(groupId).pipe(Effect.orDie)
        const baseBranch = groupOpt._tag === "Some" ? groupOpt.value.base_branch : null
        const targetBranch =
          (yield* git
            .currentBranch(project.localPath)
            .pipe(Effect.orElseSucceed(() => undefined))) ?? null
        const currentHead = yield* git
          .revParse(project.localPath, "HEAD")
          .pipe(Effect.mapError((error) => new CompareUnavailable({ reason: error.message })))
        if (currentHead === undefined) {
          return yield* new CompareUnavailable({
            reason: "The project checkout has no HEAD commit to apply onto.",
          })
        }
        const status = yield* git
          .status(project.localPath)
          .pipe(Effect.mapError((error) => new CompareUnavailable({ reason: error.message })))
        const parentDirtyFiles = status.entries.map((entry) => entry.path)
        const dirtySet = new Set(parentDirtyFiles)
        const diff = yield* git
          .diff(session.worktreePath, baseCommit)
          .pipe(Effect.mapError((error) => new CompareUnavailable({ reason: error.message })))
        const candidateFiles = diff.files.map((file) => file.filePath)
        const overlappingFiles = candidateFiles.filter((file) => dirtySet.has(file))
        const detected = yield* candidateChanges(session.worktreePath, baseCommit).pipe(
          Effect.orElseSucceed(() => ({ changes: [], tampered: [] as Array<ArenaTamperedPath> })),
        )

        if (diff.files.length === 0) {
          return {
            groupId,
            sessionId: session.id,
            baseBranch,
            targetBranch,
            baseCommit,
            currentHead,
            parentAdvanced: currentHead !== baseCommit,
            parentDirtyFiles,
            overlappingFiles,
            files: [],
            canApplyCleanly: false,
            conflictDetail: "This candidate has no file changes to apply.",
            tamperedPaths: detected.tampered,
          } satisfies ArenaApplyPreview
        }

        const { patch, patchFile } = yield* buildPatch(session.worktreePath, baseCommit, tmpDir)
        if (patch.trim() === "") {
          return {
            groupId,
            sessionId: session.id,
            baseBranch,
            targetBranch,
            baseCommit,
            currentHead,
            parentAdvanced: currentHead !== baseCommit,
            parentDirtyFiles,
            overlappingFiles,
            files: diff.files,
            canApplyCleanly: false,
            conflictDetail: "This candidate has no file changes to apply.",
            tamperedPaths: detected.tampered,
          } satisfies ArenaApplyPreview
        }

        const check = yield* git
          .execResult(project.localPath, ["apply", "--check", "--", patchFile])
          .pipe(Effect.mapError((error) => new CompareUnavailable({ reason: error.message })))
        return {
          groupId,
          sessionId: session.id,
          baseBranch,
          targetBranch,
          baseCommit,
          currentHead,
          parentAdvanced: currentHead !== baseCommit,
          parentDirtyFiles,
          overlappingFiles,
          files: diff.files,
          canApplyCleanly: check.exitCode === 0,
          conflictDetail:
            check.exitCode === 0
              ? null
              : check.stderr.trim() || "Patch conflicts with the checkout.",
          tamperedPaths: detected.tampered,
        } satisfies ArenaApplyPreview
      }),
    )

  const createRecoveryRef = (
    projectPath: string,
    groupId: string,
    sessionId: string,
    currentHead: string,
    tmpDir: string,
  ) =>
    Effect.gen(function* () {
      const status = yield* git.status(projectPath)
      let commitSha = currentHead
      if (status.entries.length > 0) {
        const recoveryIndex = join(tmpDir, "recovery-index")
        const env = { GIT_INDEX_FILE: recoveryIndex }
        yield* git.execResult(projectPath, ["read-tree", currentHead], env)
        yield* git.execResult(projectPath, ["add", "--all"], env)
        const tree = yield* git.execResult(projectPath, ["write-tree"], env)
        if (tree.exitCode !== 0) {
          return yield* new CompareUnavailable({
            reason: `Could not capture recovery point: ${tree.stderr.trim()}`,
          })
        }
        const commit = yield* git.execResult(projectPath, [
          "commit-tree",
          tree.stdout.trim(),
          "-p",
          currentHead,
          "-m",
          `Humanity Arena recovery point before applying ${sessionId}`,
        ])
        if (commit.exitCode !== 0) {
          return yield* new CompareUnavailable({
            reason: `Could not save recovery point: ${commit.stderr.trim()}`,
          })
        }
        commitSha = commit.stdout.trim()
      }
      const stamp = Date.now().toString(36)
      const ref = `refs/humanity/arena-recovery/${groupId.slice(0, 8)}-${stamp}`
      const updated = yield* git.execResult(projectPath, ["update-ref", ref, commitSha])
      if (updated.exitCode !== 0) {
        return yield* new CompareUnavailable({
          reason: `Could not save recovery ref: ${updated.stderr.trim()}`,
        })
      }
      return ref
    }).pipe(
      Effect.mapError((error) =>
        error._tag === "CompareUnavailable"
          ? error
          : new CompareUnavailable({ reason: error.message }),
      ),
    )

  const applyToOriginalBranch = (
    groupId: string,
    session: Session,
    project: Project,
    baseCommit: string,
    createRecoveryPoint: boolean,
  ) =>
    withTmpDir((tmpDir) =>
      Effect.gen(function* () {
        const targetBranch =
          (yield* git
            .currentBranch(project.localPath)
            .pipe(Effect.orElseSucceed(() => undefined))) ?? null
        const currentHead = yield* git
          .revParse(project.localPath, "HEAD")
          .pipe(Effect.mapError((error) => new CompareUnavailable({ reason: error.message })))
        if (currentHead === undefined) {
          return yield* new CompareUnavailable({
            reason: "The project checkout has no HEAD commit to apply onto.",
          })
        }
        const diff = yield* git
          .diff(session.worktreePath, baseCommit)
          .pipe(Effect.mapError((error) => new CompareUnavailable({ reason: error.message })))
        if (diff.files.length === 0) {
          return yield* new CompareUnavailable({
            reason: "This candidate has no file changes to apply.",
          })
        }
        const { patch, patchFile } = yield* buildPatch(session.worktreePath, baseCommit, tmpDir)
        if (patch.trim() === "") {
          return yield* new CompareUnavailable({
            reason: "This candidate has no file changes to apply.",
          })
        }
        const check = yield* git
          .execResult(project.localPath, ["apply", "--check", "--", patchFile])
          .pipe(Effect.mapError((error) => new CompareUnavailable({ reason: error.message })))
        if (check.exitCode !== 0) {
          return yield* new CompareUnavailable({
            reason: `Could not apply cleanly to the checkout: ${check.stderr.trim() || "patch conflict"}`,
          })
        }
        const recoveryRef = createRecoveryPoint
          ? yield* createRecoveryRef(project.localPath, groupId, session.id, currentHead, tmpDir)
          : null
        const applied = yield* git
          .execResult(project.localPath, ["apply", "--", patchFile])
          .pipe(Effect.mapError((error) => new CompareUnavailable({ reason: error.message })))
        if (applied.exitCode !== 0) {
          return yield* new CompareUnavailable({
            reason: `Failed to apply patch: ${applied.stderr.trim()}`,
          })
        }
        const decidedAt = yield* now
        yield* recordDecision(groupId, {
          kind: "applied",
          sessionId: session.id,
          decidedAt,
          targetBranch,
          recoveryRef,
          sourceSessions: [session.id],
        })
        return {
          groupId,
          sessionId: session.id,
          targetBranch,
          appliedFiles: diff.files.map((file) => file.filePath),
          recoveryRef,
        } satisfies ArenaApplyResult
      }),
    )

  const recordDecision = (groupId: string, decision: ArenaDecision) =>
    sql`
      UPDATE arena_groups
      SET decision_json = ${JSON.stringify(decision)}, undone_at = NULL
      WHERE group_id = ${groupId}
    `.pipe(Effect.asVoid, Effect.orDie)

  const combineFiles = (
    targetWorktreePath: string,
    sourcesBySession: ReadonlyMap<string, Session>,
    baseCommit: string,
    picks: ReadonlyArray<ArenaCombinePick>,
  ) =>
    Effect.gen(function* () {
      for (const pick of picks) {
        const source = sourcesBySession.get(pick.sessionId)
        if (source === undefined) {
          return yield* new CompareUnavailable({
            reason: "One of the selected candidates is not part of this Arena.",
          })
        }
        const detected = yield* candidateChanges(source.worktreePath, baseCommit).pipe(
          Effect.mapError((error) => new CompareUnavailable({ reason: error.message })),
        )
        const match = detected.changes.find((change) => change.path === pick.filePath)
        if (match === undefined) {
          return yield* new CompareUnavailable({
            reason: `File "${pick.filePath}" was not changed by that candidate.`,
          })
        }
        yield* Effect.tryPromise(() =>
          syncPath(source.worktreePath, targetWorktreePath, match.path, match.status === "D"),
        ).pipe(
          Effect.mapError(
            (cause) =>
              new CompareUnavailable({
                reason: `Could not copy "${match.path}": ${String(cause)}`,
              }),
          ),
        )
      }
    })

  const inspect = (options: {
    readonly groupId: string
    readonly project: Project
    readonly sessions: ReadonlyArray<Session>
    readonly currentSuites: ReadonlyArray<CheckSuite>
    readonly patterns: ReadonlyArray<string>
    readonly extraUserMessages: ReadonlyMap<string, number>
    readonly setupNotes: ReadonlyMap<string, string>
  }) =>
    Effect.gen(function* () {
      const groupOpt = yield* findGroup(options.groupId).pipe(Effect.orDie)
      if (groupOpt._tag === "None") {
        return {
          arena: null as ArenaInfo | null,
          evaluations: new Map<string, ArenaCandidateEvaluation>(),
        }
      }
      const group = groupOpt.value
      const evalRows = yield* findEvaluations(options.groupId).pipe(Effect.orDie)
      const evalBySession = new Map(evalRows.map((row) => [row.session_id, row]))
      const baselineState: ArenaBaseline["state"] =
        group.baseline_state === "running" && !runningBaselines.has(options.groupId)
          ? "interrupted"
          : group.baseline_state
      const baseline: ArenaBaseline = {
        state: baselineState,
        startedAt: group.baseline_started_at,
        endedAt: group.baseline_ended_at,
        results: group.baseline_results_json,
        error: group.baseline_error,
      }
      const baselineBySuite = new Map(
        group.baseline_results_json.map((result) => [result.suite, result.outcome]),
      )
      const currentSuiteMap = new Map(
        options.currentSuites.map((suite) => [suite.name, suiteDefinitionHash(suite.command)]),
      )
      const suites = group.suites_json.map((suite) => ({
        name: suite.name,
        command: suite.command,
        definitionChanged: currentSuiteMap.get(suite.name) !== suite.definition,
      }))

      const evaluations = new Map<string, ArenaCandidateEvaluation>()
      for (const session of options.sessions) {
        const row = evalBySession.get(session.id)
        if (row === undefined) continue
        const state: ArenaEvaluationState =
          row.state === "running" && !runningCandidates.has(session.id) ? "interrupted" : row.state
        const currentRev =
          session.status === "ended" || state === "skipped"
            ? null
            : yield* checkRevision(git, session.worktreePath, options.patterns)
        const freshness = state === "skipped" ? "unknown" : evalFreshness(row, currentRev)
        const resultBySuite = new Map(row.results_json.map((result) => [result.suite, result]))
        const comparable = row.comparability === "comparable" && baselineState === "completed"
        const suiteEvals: Array<ArenaSuiteEvaluation> = group.suites_json.map((suite) => {
          const baseOutcome = baselineBySuite.get(suite.name) ?? null
          const candResult = resultBySuite.get(suite.name) ?? null
          return {
            suite: suite.name,
            baselineOutcome: baseOutcome,
            candidate: candResult,
            comparison: compareSuiteOutcome(baseOutcome, candResult, comparable),
          }
        })
        evaluations.set(session.id, {
          state,
          comparability: row.comparability,
          comparabilityNote: row.comparability_note,
          freshness,
          baselineTestsPreserved: row.baseline_tests_preserved === 1,
          tamperedPaths: row.tampered_paths_json,
          startedAt: row.started_at,
          endedAt: row.ended_at,
          suites: suiteEvals,
          error: row.error,
        })
      }

      const differences = computeArenaDifferences({
        sessions: options.sessions,
        frozenSuites: group.suites_json,
        currentSuites: options.currentSuites,
        extraUserMessages: options.extraUserMessages,
        setupNotes: options.setupNotes,
      })

      const arena: ArenaInfo = {
        baseBranch: group.base_branch,
        suites,
        baseline,
        differences: [...differences],
        decision: group.decision_json,
      }
      return { arena, evaluations }
    })

  return {
    initGroup,
    ensureGroup,
    syncSuitesIfEmpty,
    runBaseline,
    evaluateCandidate,
    previewApply,
    applyToOriginalBranch,
    recordDecision,
    combineFiles,
    inspect,
  }
})
