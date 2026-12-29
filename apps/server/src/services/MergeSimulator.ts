import {
  type ChecksOutcome,
  ChecksResult,
  type CheckSuite,
  checkSuitesOf,
  CHECKS_TIMEOUT_MS,
  effectiveSettingsOf,
  isNoProject,
  maskCommandSecrets,
  MAX_SIMULATION_BRANCHES,
  type MergeSimulation,
  type MergeSimulationCandidate,
  MergeSimulationStatus,
  MergeSimulationUnavailable,
  type Project,
  ProjectId,
  type ProjectNotFound,
  SimulatedBranch,
  type SimulationCheckCause,
  SimulationCombination,
  type SimulationStep,
  SimulationStep as SimulationStepSchema,
  type SimulationSuiteResult,
  SimulationSuiteResult as SimulationSuiteResultSchema,
} from "@humanity/contracts"
import { Clock, Context, DateTime, Effect, Fiber, FileSystem, Layer, Schema } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { SqlClient, SqlSchema } from "effect/sql"
import { createHash, randomUUID } from "node:crypto"
import { mkdir, readdir, realpath } from "node:fs/promises"
import { dirname, join } from "node:path"
import { SessionRepo } from "../db/SessionRepo.ts"
import { isInsideDir } from "../paths.ts"
import { runProcess } from "../process.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { type GitError, GitService } from "./GitService.ts"
import { projectEnvironmentVariables } from "./projectEnvironment.ts"
import { ProjectService } from "./ProjectService.ts"
import { setupCommand } from "./sessionHelpers.ts"
import { runSuiteInProcess } from "./sessionScripts.ts"
import { copyIgnoredFiles, removeOnceFree } from "./worktreeLifecycle.ts"

const now = Effect.map(DateTime.now, DateTime.formatIso)

const GIT_SIM_IDENTITY = ["-c", "user.name=Humanity", "-c", "user.email=humanity@local"]

const MAX_NARROW_COMBOS = 6

const maskedEvidence = (result: ChecksResult): ChecksResult => ({
  ...result,
  command: maskCommandSecrets(result.command),
  output: maskCommandSecrets(result.output).slice(-2048),
})

export const cleanCommitFingerprint = (realWorktreePath: string, commit: string): string =>
  createHash("sha256").update(realWorktreePath).update("\0").update(commit).digest("hex")

export const attributeSuiteCause = (options: {
  readonly combinedOutcome: ChecksOutcome
  readonly baselineOutcome: ChecksOutcome | null
  readonly individualOutcomes: ReadonlyArray<{
    readonly branch: string
    readonly outcome: ChecksOutcome | null
  }>
}): SimulationCheckCause => {
  if (options.combinedOutcome === "passed") return "passed"
  if (options.baselineOutcome !== null && options.baselineOutcome !== "passed") {
    return "baseline_failure"
  }
  if (
    options.individualOutcomes.some((item) => item.outcome !== null && item.outcome !== "passed")
  ) {
    return "branch_failure"
  }
  if (
    options.individualOutcomes.length > 0 &&
    options.individualOutcomes.every((item) => item.outcome === "passed")
  ) {
    return "combination_only"
  }
  return "unknown"
}

export const narrowSubsetsOf = (
  branches: ReadonlyArray<SimulatedBranch>,
): ReadonlyArray<ReadonlyArray<SimulatedBranch>> => {
  if (branches.length <= 1) return []
  if (branches.length === 2) {
    return [[branches[0]!], [branches[1]!]]
  }
  const subsets: Array<ReadonlyArray<SimulatedBranch>> = []
  for (let i = 0; i < branches.length && subsets.length < MAX_NARROW_COMBOS; i++) {
    for (let j = i + 1; j < branches.length && subsets.length < MAX_NARROW_COMBOS; j++) {
      subsets.push([branches[i]!, branches[j]!])
    }
  }
  return subsets
}

const SimRow = Schema.Struct({
  id: Schema.String,
  project_id: ProjectId,
  target_branch: Schema.String,
  target_commit: Schema.String,
  target_uncommitted_json: Schema.fromJsonString(Schema.Array(Schema.String)),
  branches_json: Schema.fromJsonString(Schema.Array(SimulatedBranch)),
  status: MergeSimulationStatus,
  steps_json: Schema.fromJsonString(Schema.Array(SimulationStepSchema)),
  baseline_json: Schema.fromJsonString(Schema.Array(ChecksResult)),
  suites_json: Schema.fromJsonString(Schema.Array(SimulationSuiteResultSchema)),
  combinations_json: Schema.fromJsonString(Schema.Array(SimulationCombination)),
  error: Schema.NullOr(Schema.String),
  started_at: Schema.String,
  ended_at: Schema.NullOr(Schema.String),
})
type SimRow = typeof SimRow.Type

type SimFailure = ProjectNotFound | GitError | MergeSimulationUnavailable

export class MergeSimulator extends Context.Service<
  MergeSimulator,
  {
    readonly candidates: (
      projectId: string,
    ) => Effect.Effect<ReadonlyArray<MergeSimulationCandidate>, ProjectNotFound | GitError>
    readonly list: (
      projectId: string,
    ) => Effect.Effect<ReadonlyArray<MergeSimulation>, ProjectNotFound | GitError>
    readonly run: (options: {
      readonly projectId: string
      readonly targetBranch: string
      readonly branches: ReadonlyArray<string>
      readonly runChecks: boolean
      readonly checkBaseline?: boolean | undefined
    }) => Effect.Effect<MergeSimulation, SimFailure>
    readonly narrow: (simulationId: string) => Effect.Effect<MergeSimulation, SimFailure>
    readonly cancel: (simulationId: string) => Effect.Effect<MergeSimulation, SimFailure>
  }
>()("humanity/MergeSimulator") {
  static readonly layer = Layer.effect(
    MergeSimulator,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const git = yield* GitService
      const fs = yield* FileSystem.FileSystem
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const projects = yield* ProjectService
      const sessions = yield* SessionRepo
      const config = yield* ServerConfig
      const serviceScope = yield* Effect.scope

      const runningFibers = new Map<string, Fiber.Fiber<void, never>>()

      const selectByProject = SqlSchema.findAll({
        Request: Schema.String,
        Result: SimRow,
        execute: (projectId) =>
          sql`SELECT * FROM merge_simulations WHERE project_id = ${projectId} ORDER BY started_at DESC, rowid DESC LIMIT 20`,
      })

      const selectById = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: SimRow,
        execute: (id) => sql`SELECT * FROM merge_simulations WHERE id = ${id}`,
      })

      const hydrate = (
        project: Project,
        row: SimRow,
        live: ReadonlySet<string>,
      ): Effect.Effect<MergeSimulation> =>
        Effect.gen(function* () {
          const moved: Array<string> = []
          const targetNow = yield* git
            .revParse(project.localPath, row.target_branch)
            .pipe(Effect.orElseSucceed(() => undefined))
          if (targetNow !== row.target_commit) moved.push(row.target_branch)
          for (const item of row.branches_json) {
            const current = yield* git
              .revParse(project.localPath, item.branch)
              .pipe(Effect.orElseSucceed(() => undefined))
            if (current !== item.commit) moved.push(item.branch)
          }
          const status = row.status === "running" && !live.has(row.id) ? "interrupted" : row.status
          return {
            id: row.id,
            projectId: row.project_id,
            targetBranch: row.target_branch,
            targetCommit: row.target_commit,
            targetUncommittedFiles: row.target_uncommitted_json,
            branches: row.branches_json,
            status,
            stale: moved.length > 0,
            movedBranches: moved,
            steps: row.steps_json,
            baseline: row.baseline_json,
            suites: row.suites_json,
            combinations: row.combinations_json,
            error: row.error,
            startedAt: row.started_at,
            endedAt: row.ended_at,
          }
        })

      // Mark unfinished rows from a previous daemon as interrupted before accepting new runs.
      yield* sql`
        UPDATE merge_simulations
        SET status = 'interrupted', ended_at = COALESCE(ended_at, ${yield* now})
        WHERE status = 'running'
      `.pipe(Effect.orDie)

      // Clean up orphaned merge-sim detached worktrees in the background.
      yield* Effect.gen(function* () {
        const allProjects = yield* projects.list
        for (const project of allProjects) {
          const simRoot = join(config.worktreesDir, project.id, "merge-sim")
          const entries = yield* Effect.tryPromise(() =>
            readdir(simRoot, { withFileTypes: true }),
          ).pipe(Effect.orElseSucceed(() => []))
          for (const entry of entries) {
            if (!entry.isDirectory()) continue
            const target = join(simRoot, entry.name)
            if (!isInsideDir(config.worktreesDir, target)) continue
            yield* git.worktreeRemove(project.localPath, target).pipe(
              Effect.catch(() => removeOnceFree(fs, target)),
              Effect.ignore,
            )
          }
        }
      }).pipe(Effect.ignore, Effect.forkIn(serviceScope))

      const withDetachedWorktree = <A, E>(
        project: Project,
        baseCommit: string,
        tag: string,
        fn: (worktreePath: string) => Effect.Effect<A, E>,
      ) =>
        Effect.suspend(() => {
          const simPath = join(
            config.worktreesDir,
            project.id,
            "merge-sim",
            `${tag}-${randomUUID().slice(0, 8)}`,
          )
          return Effect.gen(function* () {
            yield* Effect.tryPromise(() => mkdir(dirname(simPath), { recursive: true })).pipe(
              Effect.mapError((cause) => ({
                kind: "setup" as const,
                detail: `Could not prepare simulation folder: ${String(cause)}`,
              })),
            )
            yield* git
              .exec(project.localPath, [
                "worktree",
                "add",
                "--quiet",
                "--detach",
                "--",
                simPath,
                baseCommit,
              ])
              .pipe(
                Effect.mapError((error) => ({
                  kind: "setup" as const,
                  detail: `Could not create detached worktree: ${error.message}`,
                })),
              )
            const effective = effectiveSettingsOf(project)
            yield* copyIgnoredFiles(project.localPath, simPath, effective.copyIgnoredFiles)
            const setup = setupCommand(effective.setupScript)
            if (setup !== undefined) {
              const env = yield* projectEnvironmentVariables(fs, config, project.id)
              const ran = yield* runProcess(
                spawner,
                ChildProcess.make(setup, [], {
                  cwd: simPath,
                  shell: true,
                  extendEnv: true,
                  env: { ...env },
                }),
              ).pipe(
                Effect.timeoutOption(CHECKS_TIMEOUT_MS),
                Effect.mapError((error) => ({
                  kind: "setup" as const,
                  detail: `Worktree setup failed: ${String(error)}`,
                })),
              )
              if (ran._tag === "None") {
                return yield* Effect.fail({
                  kind: "setup" as const,
                  detail: "Worktree setup timed out.",
                })
              }
              if (ran.value.exitCode !== 0) {
                return yield* Effect.fail({
                  kind: "setup" as const,
                  detail: `Worktree setup failed with exit code ${ran.value.exitCode}.`,
                })
              }
            }
            return yield* fn(simPath)
          }).pipe(
            Effect.ensuring(
              git.worktreeRemove(project.localPath, simPath).pipe(
                Effect.catch(() => removeOnceFree(fs, simPath)),
                Effect.ignore,
              ),
            ),
          )
        })

      const runSuites = (project: Project, cwd: string, suites: ReadonlyArray<CheckSuite>) =>
        Effect.gen(function* () {
          const env = yield* projectEnvironmentVariables(fs, config, project.id)
          const results: Array<ChecksResult> = []
          for (const suite of suites) {
            const started = yield* Clock.currentTimeMillis
            const ran = yield* runSuiteInProcess(spawner, cwd, env, suite, started)
            results.push(maskedEvidence(ran))
          }
          return results
        })

      const storedOutcomesForCommit = (
        projectId: string,
        commit: string,
      ): Effect.Effect<ReadonlyMap<string, ChecksOutcome>> =>
        Effect.gen(function* () {
          const rows = yield* sql<{
            worktree_path: string
            revision_json: string | null
            final_revision_json: string | null
            results_json: string
          }>`
            SELECT s.worktree_path, r.revision_json, r.final_revision_json, r.results_json
            FROM check_runs r
            JOIN sessions s ON s.id = r.session_id
            WHERE s.project_id = ${projectId}
              AND r.ended_at IS NOT NULL
              AND r.revision_json IS NOT NULL
              AND r.revision_json = r.final_revision_json
              AND json_extract(r.revision_json, '$.head') = ${commit}
            ORDER BY r.rowid DESC
            LIMIT 20
          `.pipe(Effect.orDie)

          const outcomes = new Map<string, ChecksOutcome>()
          for (const row of rows) {
            const real = yield* Effect.tryPromise(() => realpath(row.worktree_path)).pipe(
              Effect.orElseSucceed(() => undefined),
            )
            if (real === undefined) continue
            const expectedFp = cleanCommitFingerprint(real, commit)
            let rev: { readonly fingerprint?: string } | null
            try {
              rev =
                row.revision_json === null
                  ? null
                  : (JSON.parse(row.revision_json) as { fingerprint?: string })
            } catch {
              continue
            }
            if (rev?.fingerprint !== expectedFp) continue
            let results: ReadonlyArray<ChecksResult>
            try {
              results = JSON.parse(row.results_json) as ReadonlyArray<ChecksResult>
            } catch {
              continue
            }
            for (const item of results) {
              if (!outcomes.has(item.suite)) outcomes.set(item.suite, item.outcome)
            }
          }
          return outcomes
        })

      const executeCombination = (options: {
        readonly project: Project
        readonly targetCommit: string
        readonly branches: ReadonlyArray<SimulatedBranch>
        readonly suites: ReadonlyArray<CheckSuite>
        readonly runChecks: boolean
        readonly baselineBySuite: ReadonlyMap<string, ChecksOutcome>
        readonly individualByBranch: ReadonlyMap<string, ReadonlyMap<string, ChecksOutcome>>
        readonly kind: SimulationCombination["kind"]
        readonly tag: string
      }): Effect.Effect<SimulationCombination> =>
        Effect.gen(function* () {
          const comboId = randomUUID()
          const startedAt = yield* now
          const outcome = yield* withDetachedWorktree(
            options.project,
            options.targetCommit,
            options.tag,
            (simPath) =>
              Effect.gen(function* () {
                const steps: Array<SimulationStep> = []
                let conflicted = false
                for (const item of options.branches) {
                  if (conflicted) {
                    steps.push({
                      branch: item.branch,
                      commit: item.commit,
                      outcome: "skipped",
                      conflictingFiles: [],
                      detail: "Skipped after an earlier conflict.",
                    })
                    continue
                  }
                  const merged = yield* git
                    .execResult(simPath, [
                      ...GIT_SIM_IDENTITY,
                      "merge",
                      "--no-ff",
                      "--no-edit",
                      "--no-gpg-sign",
                      "--end-of-options",
                      item.commit,
                    ])
                    .pipe(
                      Effect.mapError((error) => ({
                        kind: "setup" as const,
                        detail: error.message,
                      })),
                    )
                  if (merged.exitCode === 0) {
                    steps.push({
                      branch: item.branch,
                      commit: item.commit,
                      outcome: "merged",
                      conflictingFiles: [],
                      detail: null,
                    })
                    continue
                  }
                  const conflictOut = yield* git
                    .execResult(simPath, [
                      "-c",
                      "core.quotepath=false",
                      "diff",
                      "--name-only",
                      "--diff-filter=U",
                      "-z",
                    ])
                    .pipe(Effect.orElseSucceed(() => ({ stdout: "", stderr: "", exitCode: 0 })))
                  const conflictingFiles = conflictOut.stdout.split("\0").filter(Boolean)
                  yield* git.execResult(simPath, ["merge", "--abort"]).pipe(Effect.ignore)
                  conflicted = true
                  steps.push({
                    branch: item.branch,
                    commit: item.commit,
                    outcome: "conflict",
                    conflictingFiles,
                    detail:
                      conflictingFiles.length > 0
                        ? `Conflicting files: ${conflictingFiles.join(", ")}`
                        : merged.stderr.trim() || "Merge conflict.",
                  })
                }

                if (conflicted) {
                  return {
                    status: "conflict" as const,
                    steps,
                    suites: [] as Array<SimulationSuiteResult>,
                    error: null as string | null,
                  }
                }

                if (!options.runChecks || options.suites.length === 0) {
                  return {
                    status: "passed" as const,
                    steps,
                    suites: [] as Array<SimulationSuiteResult>,
                    error: null as string | null,
                  }
                }

                const ran = yield* runSuites(options.project, simPath, options.suites).pipe(
                  Effect.mapError((error) => ({
                    kind: "setup" as const,
                    detail: `Could not run checks: ${String(error)}`,
                  })),
                )
                const attributed: Array<SimulationSuiteResult> = ran.map((result) => {
                  const baselineOutcome = options.baselineBySuite.get(result.suite) ?? null
                  const individualOutcomes = options.branches.map((branch) => ({
                    branch: branch.branch,
                    outcome:
                      options.individualByBranch.get(branch.branch)?.get(result.suite) ?? null,
                  }))
                  return {
                    suite: result.suite,
                    result,
                    cause: attributeSuiteCause({
                      combinedOutcome: result.outcome,
                      baselineOutcome,
                      individualOutcomes,
                    }),
                    baselineOutcome,
                    individualOutcomes,
                  }
                })
                const anyFailed = attributed.some((item) => item.result.outcome !== "passed")
                return {
                  status: anyFailed ? ("checks_failed" as const) : ("passed" as const),
                  steps,
                  suites: attributed,
                  error: null as string | null,
                }
              }),
          ).pipe(
            Effect.catch((failure) =>
              Effect.succeed({
                status: "setup_error" as const,
                steps: [] as Array<SimulationStep>,
                suites: [] as Array<SimulationSuiteResult>,
                error: failure.detail,
              }),
            ),
          )

          return {
            id: comboId,
            branches: options.branches.map((b) => b.branch),
            kind: options.kind,
            status: outcome.status,
            steps: outcome.steps,
            suites: outcome.suites,
            error: outcome.error,
            startedAt,
            endedAt: yield* now,
          }
        })

      const candidates = Effect.fn("MergeSimulator.candidates")(function* (projectId: string) {
        if (isNoProject(projectId)) return []
        const project = yield* projects.get(projectId)
        const branches = (yield* git.listBranches(project.localPath)).filter((b) => !b.isRemote)
        const allSessions = yield* sessions.listByProject(projectId)
        const openByBranch = new Map(
          allSessions
            .filter((session) => session.status !== "ended" && session.branch !== null)
            .map((session) => [session.branch!, session] as const),
        )
        const checkoutStatus = yield* git
          .status(project.localPath)
          .pipe(Effect.orElseSucceed(() => ({ branch: null, ahead: 0, behind: 0, entries: [] })))
        const checkoutDirty = checkoutStatus.entries.map((entry) => entry.path)

        const result: Array<MergeSimulationCandidate> = []
        for (const branch of branches) {
          const commit = yield* git
            .revParse(project.localPath, branch.name)
            .pipe(Effect.orElseSucceed(() => undefined))
          if (commit === undefined) continue
          const linked = openByBranch.get(branch.name)
          let uncommittedFiles: ReadonlyArray<string> = []
          if (linked !== undefined && linked.inWorktree) {
            const st = yield* git
              .status(linked.worktreePath)
              .pipe(
                Effect.orElseSucceed(() => ({ branch: null, ahead: 0, behind: 0, entries: [] })),
              )
            uncommittedFiles = st.entries.map((entry) => entry.path)
          } else if (branch.isCurrent) {
            uncommittedFiles = checkoutDirty
          }
          result.push({
            branch: branch.name,
            commit,
            isDefault: branch.name === project.defaultBranch,
            isCurrent: branch.isCurrent,
            sessionId: linked?.id ?? null,
            sessionTitle: linked?.title ?? null,
            uncommittedFiles: [...uncommittedFiles],
          })
        }
        return result
      })

      const list = Effect.fn("MergeSimulator.list")(function* (projectId: string) {
        if (isNoProject(projectId)) return []
        const project = yield* projects.get(projectId)
        const live = new Set(runningFibers.keys())
        const rows = yield* selectByProject(projectId).pipe(Effect.orDie)
        return yield* Effect.forEach(rows, (row) => hydrate(project, row, live))
      })

      const run = Effect.fn("MergeSimulator.run")(function* (options: {
        readonly projectId: string
        readonly targetBranch: string
        readonly branches: ReadonlyArray<string>
        readonly runChecks: boolean
        readonly checkBaseline?: boolean | undefined
      }) {
        if (isNoProject(options.projectId)) {
          return yield* new MergeSimulationUnavailable({
            reason: "Merge simulation requires a Git project.",
          })
        }
        const unique = [...new Set(options.branches.map((b) => b.trim()).filter(Boolean))]
        if (unique.length < 2) {
          return yield* new MergeSimulationUnavailable({
            reason: "Select at least two branches to simulate together.",
          })
        }
        if (unique.length > MAX_SIMULATION_BRANCHES) {
          return yield* new MergeSimulationUnavailable({
            reason: `Select at most ${MAX_SIMULATION_BRANCHES} branches per simulation.`,
          })
        }
        if (unique.includes(options.targetBranch)) {
          return yield* new MergeSimulationUnavailable({
            reason: "Source branches must be different from the target branch.",
          })
        }
        const project = yield* projects.get(options.projectId)
        const allCandidates = yield* candidates(options.projectId)
        const byBranch = new Map(allCandidates.map((item) => [item.branch, item] as const))
        const target = byBranch.get(options.targetBranch)
        if (target === undefined) {
          return yield* new MergeSimulationUnavailable({
            reason: `Target branch "${options.targetBranch}" was not found in this repository.`,
          })
        }
        const pinnedBranches: Array<SimulatedBranch> = []
        for (const name of unique) {
          const found = byBranch.get(name)
          if (found === undefined) {
            return yield* new MergeSimulationUnavailable({
              reason: `Branch "${name}" was not found in this repository.`,
            })
          }
          pinnedBranches.push({
            branch: found.branch,
            commit: found.commit,
            sessionId: found.sessionId,
            uncommittedFiles: found.uncommittedFiles,
          })
        }

        const id = randomUUID()
        const startedAt = yield* now
        yield* sql`
          INSERT INTO merge_simulations (
            id, project_id, target_branch, target_commit, target_uncommitted_json,
            branches_json, status, started_at
          ) VALUES (
            ${id}, ${project.id}, ${target.branch}, ${target.commit},
            ${JSON.stringify(target.uncommittedFiles)},
            ${JSON.stringify(pinnedBranches)}, 'running', ${startedAt}
          )
        `.pipe(Effect.orDie)

        const suites = checkSuitesOf(effectiveSettingsOf(project))
        const shouldRunChecks = options.runChecks && suites.length > 0

        const job = Effect.gen(function* () {
          let baselineResults: ReadonlyArray<ChecksResult> = []
          const baselineBySuite = new Map<string, ChecksOutcome>()
          const individualByBranch = new Map<string, ReadonlyMap<string, ChecksOutcome>>()

          if (shouldRunChecks) {
            const cachedTarget = yield* storedOutcomesForCommit(project.id, target.commit)
            for (const [name, out] of cachedTarget) baselineBySuite.set(name, out)

            for (const item of pinnedBranches) {
              const cached = yield* storedOutcomesForCommit(project.id, item.commit)
              individualByBranch.set(item.branch, cached)
            }

            if (options.checkBaseline === true && cachedTarget.size < suites.length) {
              const baseRan = yield* withDetachedWorktree(
                project,
                target.commit,
                `base-${id.slice(0, 8)}`,
                (simPath) =>
                  runSuites(project, simPath, suites).pipe(
                    Effect.mapError((error) => ({ kind: "setup" as const, detail: String(error) })),
                  ),
              ).pipe(
                Effect.map((results) => ({ ok: true as const, results })),
                Effect.catch((error) =>
                  Effect.succeed({ ok: false as const, error: error.detail }),
                ),
              )
              if (baseRan.ok) {
                baselineResults = baseRan.results
                for (const item of baseRan.results) baselineBySuite.set(item.suite, item.outcome)
              }
            }
          }

          const primary = yield* executeCombination({
            project,
            targetCommit: target.commit,
            branches: pinnedBranches,
            suites,
            runChecks: shouldRunChecks,
            baselineBySuite,
            individualByBranch,
            kind: "full",
            tag: `sim-${id.slice(0, 8)}`,
          })

          // If combined checks failed and we didn't already run baseline, run baseline once so
          // known baseline failures are distinguished from integration failures.
          let finalSuites = primary.suites
          if (
            primary.status === "checks_failed" &&
            baselineResults.length === 0 &&
            baselineBySuite.size < suites.length
          ) {
            const baseRan = yield* withDetachedWorktree(
              project,
              target.commit,
              `base-${id.slice(0, 8)}`,
              (simPath) =>
                runSuites(project, simPath, suites).pipe(
                  Effect.mapError((error) => ({ kind: "setup" as const, detail: String(error) })),
                ),
            ).pipe(
              Effect.map((results) => ({ ok: true as const, results })),
              Effect.catch(() => Effect.succeed({ ok: false as const })),
            )
            if (baseRan.ok) {
              baselineResults = baseRan.results
              for (const item of baseRan.results) baselineBySuite.set(item.suite, item.outcome)
              finalSuites = primary.suites.map((suiteItem) => {
                const baselineOutcome = baselineBySuite.get(suiteItem.suite) ?? null
                return {
                  ...suiteItem,
                  baselineOutcome,
                  cause: attributeSuiteCause({
                    combinedOutcome: suiteItem.result.outcome,
                    baselineOutcome,
                    individualOutcomes: suiteItem.individualOutcomes,
                  }),
                }
              })
            }
          }

          const finalPrimary: SimulationCombination = { ...primary, suites: finalSuites }
          yield* sql`
            UPDATE merge_simulations
            SET status = ${finalPrimary.status},
                steps_json = ${JSON.stringify(finalPrimary.steps)},
                baseline_json = ${JSON.stringify(baselineResults)},
                suites_json = ${JSON.stringify(finalSuites)},
                combinations_json = ${JSON.stringify([finalPrimary])},
                error = ${finalPrimary.error},
                ended_at = ${yield* now}
            WHERE id = ${id} AND status = 'running'
          `.pipe(Effect.orDie)
        }).pipe(
          Effect.onInterrupt(() =>
            sql`
              UPDATE merge_simulations
              SET status = 'cancelled', ended_at = COALESCE(ended_at, ${new Date().toISOString()})
              WHERE id = ${id} AND status = 'running'
            `.pipe(Effect.ignore),
          ),
          Effect.catchCause((cause) =>
            Effect.gen(function* () {
              yield* Effect.logWarning("merge simulation failed unexpectedly", {
                id,
                cause: String(cause),
              })
              yield* sql`
                UPDATE merge_simulations
                SET status = 'setup_error', error = ${String(cause)}, ended_at = ${new Date().toISOString()}
                WHERE id = ${id} AND status = 'running'
              `.pipe(Effect.ignore)
            }),
          ),
          Effect.ensuring(
            Effect.sync(() => {
              runningFibers.delete(id)
            }),
          ),
        )

        const fiber = yield* Effect.forkIn(job, serviceScope)
        runningFibers.set(id, fiber)

        const live = new Set(runningFibers.keys())
        const row = yield* selectById(id).pipe(Effect.orDie)
        if (row._tag === "None") {
          return yield* new MergeSimulationUnavailable({ reason: "Simulation record not found." })
        }
        return yield* hydrate(project, row.value, live)
      })

      const narrow = Effect.fn("MergeSimulator.narrow")(function* (simulationId: string) {
        const rowOpt = yield* selectById(simulationId).pipe(Effect.orDie)
        if (rowOpt._tag === "None") {
          return yield* new MergeSimulationUnavailable({
            reason: "That simulation no longer exists.",
          })
        }
        const row = rowOpt.value
        if (runningFibers.has(row.id) || row.status === "running") {
          return yield* new MergeSimulationUnavailable({
            reason: "Wait for the simulation to finish before narrowing failures.",
          })
        }
        const project = yield* projects.get(row.project_id)
        const subsets = narrowSubsetsOf(row.branches_json)
        if (subsets.length === 0) {
          return yield* hydrate(project, row, new Set(runningFibers.keys()))
        }
        const suites = checkSuitesOf(effectiveSettingsOf(project))
        const shouldRunChecks = row.suites_json.length > 0 && suites.length > 0
        const baselineBySuite = new Map<string, ChecksOutcome>(
          row.baseline_json.map((r) => [r.suite, r.outcome] as const),
        )
        const individualByBranch = new Map<string, Map<string, ChecksOutcome>>()
        for (const branch of row.branches_json) {
          const cached = yield* storedOutcomesForCommit(project.id, branch.commit)
          individualByBranch.set(branch.branch, new Map(cached))
        }

        const existingKeys = new Set(
          row.combinations_json.map((combo) => combo.branches.join("\0")),
        )
        const added: Array<SimulationCombination> = []
        for (const subset of subsets) {
          const key = subset.map((b) => b.branch).join("\0")
          if (existingKeys.has(key)) continue
          const combo = yield* executeCombination({
            project,
            targetCommit: row.target_commit,
            branches: subset,
            suites,
            runChecks: shouldRunChecks,
            baselineBySuite,
            individualByBranch,
            kind: "narrowed",
            tag: `nar-${row.id.slice(0, 6)}`,
          })
          added.push(combo)
          existingKeys.add(key)
          // Record verified single-branch outcomes to improve primary cause attribution!
          if (subset.length === 1 && combo.suites.length > 0) {
            const branchName = subset[0]!.branch
            const map = individualByBranch.get(branchName) ?? new Map<string, ChecksOutcome>()
            for (const s of combo.suites) map.set(s.suite, s.result.outcome)
            individualByBranch.set(branchName, map)
          }
        }

        // Re-attribute the primary combination's failing suites with newly verified individual runs.
        const updatedSuites: ReadonlyArray<SimulationSuiteResult> = row.suites_json.map((item) => {
          const individualOutcomes = row.branches_json.map((branch) => ({
            branch: branch.branch,
            outcome:
              individualByBranch.get(branch.branch)?.get(item.suite) ??
              item.individualOutcomes.find((each) => each.branch === branch.branch)?.outcome ??
              null,
          }))
          return {
            ...item,
            individualOutcomes,
            cause: attributeSuiteCause({
              combinedOutcome: item.result.outcome,
              baselineOutcome: item.baselineOutcome,
              individualOutcomes,
            }),
          }
        })

        const nextCombos = [
          ...row.combinations_json.map((combo, index) =>
            index === 0 ? { ...combo, suites: [...updatedSuites] } : combo,
          ),
          ...added,
        ]

        yield* sql`
          UPDATE merge_simulations
          SET suites_json = ${JSON.stringify(updatedSuites)},
              combinations_json = ${JSON.stringify(nextCombos)}
          WHERE id = ${row.id}
        `.pipe(Effect.orDie)

        const live = new Set(runningFibers.keys())
        const refreshed = yield* selectById(row.id).pipe(Effect.orDie)
        return yield* hydrate(project, refreshed._tag === "Some" ? refreshed.value : row, live)
      })

      const cancel = Effect.fn("MergeSimulator.cancel")(function* (simulationId: string) {
        const rowOpt = yield* selectById(simulationId).pipe(Effect.orDie)
        if (rowOpt._tag === "None") {
          return yield* new MergeSimulationUnavailable({
            reason: "That simulation no longer exists.",
          })
        }
        const row = rowOpt.value
        const project = yield* projects.get(row.project_id)
        const fiber = runningFibers.get(simulationId)
        if (fiber !== undefined) {
          yield* Fiber.interrupt(fiber)
          runningFibers.delete(simulationId)
        }
        yield* sql`
          UPDATE merge_simulations
          SET status = CASE WHEN status = 'running' THEN 'cancelled' ELSE status END,
              ended_at = COALESCE(ended_at, ${yield* now})
          WHERE id = ${simulationId}
        `.pipe(Effect.orDie)
        const live = new Set(runningFibers.keys())
        const refreshed = yield* selectById(simulationId).pipe(Effect.orDie)
        return yield* hydrate(project, refreshed._tag === "Some" ? refreshed.value : row, live)
      })

      return MergeSimulator.of({
        candidates,
        list,
        run,
        narrow,
        cancel,
      })
    }),
  )
}
