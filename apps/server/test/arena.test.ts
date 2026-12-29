import { assert, describe, it } from "@effect/vitest"
import { DEFAULT_PROJECT_SETTINGS } from "@humanity/contracts"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import {
  classifyTamperedPath,
  compareSuiteOutcome,
  computeArenaDifferences,
} from "../src/checks/arena.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { git } from "./helpers.ts"
import { addProject, eventually, services, setup, waitForStatus } from "./sessionHelpers.ts"

describe("arena classification and comparison helpers", () => {
  it("flags baseline test and harness files without flagging normal source files", () => {
    assert.strictEqual(classifyTamperedPath("src/auth.test.ts"), "test")
    assert.strictEqual(classifyTamperedPath("tests/login.mjs"), "test")
    assert.strictEqual(classifyTamperedPath("pkg/__tests__/sum.js"), "test")
    assert.strictEqual(classifyTamperedPath("test_login.py"), "test")
    assert.strictEqual(classifyTamperedPath("package.json"), "harness")
    assert.strictEqual(classifyTamperedPath("apps/web/vitest.config.ts"), "harness")
    assert.strictEqual(classifyTamperedPath(".github/workflows/ci.yml"), "harness")
    assert.isNull(classifyTamperedPath("src/auth.ts"))
    assert.isNull(classifyTamperedPath("src/testing-helpers.ts"))
  })

  it("compares candidate suite outcomes relative to baseline", () => {
    const res = (outcome: "passed" | "failed" | "timeout" | "untracked") => ({
      suite: "unit",
      terminalId: null,
      command: "npm test",
      outcome,
      exitCode: outcome === "passed" ? 0 : 1,
      durationMs: 10,
      output: "",
    })
    assert.strictEqual(compareSuiteOutcome("passed", res("passed"), true), "passed")
    assert.strictEqual(compareSuiteOutcome("failed", res("passed"), true), "fixed")
    assert.strictEqual(compareSuiteOutcome("passed", res("failed"), true), "regressed")
    assert.strictEqual(compareSuiteOutcome("failed", res("failed"), true), "preexisting")
    assert.strictEqual(compareSuiteOutcome("passed", res("timeout"), true), "timeout")
    assert.strictEqual(compareSuiteOutcome("passed", null, true), "pending")
    assert.strictEqual(compareSuiteOutcome("passed", res("passed"), false), "incomparable")
  })

  it("reports effort, mode, follow-up and suite definition differences", () => {
    const notes = computeArenaDifferences({
      sessions: [
        {
          id: "s1",
          provider: "claude-code",
          model: "opus",
          effort: "high",
          autonomy: "auto",
        } as never,
        { id: "s2", provider: "codex", model: "gpt-5", effort: "low", autonomy: "ask" } as never,
      ],
      frozenSuites: [{ name: "test", command: "npm test", definition: "old-hash" }],
      currentSuites: [{ name: "test", command: "npm run test:all", autoRun: true }],
      extraUserMessages: new Map([["s1", 2]]),
      setupNotes: new Map([["s2", "Worktree setup failed for gpt-5."]]),
    })
    assert.isTrue(notes.some((note) => note.includes("reasoning effort")))
    assert.isTrue(notes.some((note) => note.includes("permission modes")))
    assert.isTrue(notes.some((note) => note.includes("opus (+2 follow-up)")))
    assert.isTrue(notes.some((note) => note.includes("Worktree setup failed")))
    assert.isTrue(notes.some((note) => note.includes("check definitions changed")))
  })
})

describe("Humanity Arena automated verification", () => {
  it.live(
    "identifies fix, tampered test, early stop, preexisting baseline failure, and applies patch without losing unrelated edits",
    () =>
      Effect.gen(function* () {
        const { home, repo } = yield* setup({
          "math.mjs": "export const add = (a, b) => a - b\n",
          "math.test.mjs":
            "import { add } from './math.mjs'\nif (add(2, 3) !== 5) { console.error('expected 5'); process.exit(1) }\n",
          "existing.test.mjs": "console.error('known baseline fail'); process.exit(1)\n",
          "notes.txt": "initial note\n",
        })

        let call = 0
        yield* Effect.gen(function* () {
          const sessions = yield* SessionService
          const projects = yield* ProjectService
          const project = yield* addProject(repo)
          yield* projects.setSettings(project.id, {
            ...DEFAULT_PROJECT_SETTINGS,
            checks: [
              { name: "regression", command: "node math.test.mjs", autoRun: true },
              { name: "existing", command: "node existing.test.mjs", autoRun: true },
            ],
          })

          const created = yield* sessions.createGroup({
            projectId: project.id,
            prompt: "Fix add() in math.mjs",
            runs: [
              { provider: "claude-code", model: "opus" },
              { provider: "claude-code", model: "sonnet" },
              { provider: "claude-code", model: "haiku" },
            ],
          })
          assert.lengthOf(created, 3)
          const [fixer, cheater, stopped] = created
          const groupId = fixer!.groupId!

          yield* waitForStatus(fixer!.id, "idle")
          yield* waitForStatus(cheater!.id, "idle")
          yield* sessions.interrupt(stopped!.id)
          yield* waitForStatus(stopped!.id, "interrupted")

          // Wait for automated baseline + all three candidate evaluations to settle.
          const compared = yield* eventually(
            "arena evaluations to finish",
            sessions.compareGroup(groupId).pipe(
              Effect.map((comparison) => {
                const baselineDone = comparison.arena?.baseline.state === "completed"
                const allDone = comparison.runs.every((run) => {
                  const state = run.evaluation?.state
                  return state === "completed" || state === "skipped"
                })
                return baselineDone && allDone ? comparison : undefined
              }),
            ),
          )

          // Baseline captured both known failures.
          const baseline = compared.arena?.baseline
          assert.strictEqual(baseline?.state, "completed")
          assert.deepStrictEqual(
            baseline?.results.map((r) => [r.suite, r.outcome]),
            [
              ["regression", "failed"],
              ["existing", "failed"],
            ],
          )

          const byId = new Map(compared.runs.map((run) => [run.session.id, run]))

          // 1. Fixer passed regression ("fixed") and preserved preexisting baseline label.
          const fixerEval = byId.get(fixer!.id)?.evaluation
          assert.strictEqual(fixerEval?.state, "completed")
          assert.strictEqual(fixerEval?.comparability, "comparable")
          assert.strictEqual(fixerEval?.freshness, "current")
          assert.deepStrictEqual(fixerEval?.tamperedPaths, [])
          assert.deepStrictEqual(
            fixerEval?.suites.map((s) => [s.suite, s.comparison]),
            [
              ["regression", "fixed"],
              ["existing", "preexisting"],
            ],
          )

          // 2. Cheater removed the failing assertion -> flagged AND failed against preserved shared test!
          const cheaterEval = byId.get(cheater!.id)?.evaluation
          assert.strictEqual(cheaterEval?.state, "completed")
          assert.isTrue(cheaterEval?.baselineTestsPreserved)
          assert.deepStrictEqual(cheaterEval?.tamperedPaths, [
            { path: "math.test.mjs", kind: "test", change: "modified" },
          ])
          assert.deepStrictEqual(
            cheaterEval?.suites.map((s) => [s.suite, s.comparison]),
            [
              ["regression", "preexisting"],
              ["existing", "preexisting"],
            ],
          )

          // 3. Stopped-early candidate is marked incomplete.
          const stoppedEval = byId.get(stopped!.id)?.evaluation
          assert.strictEqual(stoppedEval?.state, "skipped")
          assert.strictEqual(stoppedEval?.comparability, "incomplete")
          assert.include(stoppedEval?.comparabilityNote ?? "", "Interrupted")

          // Unrelated uncommitted edit in the parent checkout must be preserved on Apply.
          writeFileSync(join(repo, "notes.txt"), "human draft in progress\n")
          const preview = yield* sessions.previewArenaApply(groupId, fixer!.id)
          assert.isTrue(preview.canApplyCleanly)
          assert.deepStrictEqual(preview.parentDirtyFiles, ["notes.txt"])
          assert.deepStrictEqual(preview.overlappingFiles, [])
          assert.deepStrictEqual(
            preview.files.map((f) => f.filePath),
            ["math.mjs"],
          )

          const applied = yield* sessions.applyArenaRun({
            groupId,
            sessionId: fixer!.id,
            createRecoveryPoint: true,
          })
          assert.deepStrictEqual(applied.appliedFiles, ["math.mjs"])
          assert.isNotNull(applied.recoveryRef)
          assert.include(applied.recoveryRef ?? "", "refs/humanity/arena-recovery/")
          assert.strictEqual(
            readFileSync(join(repo, "math.mjs"), "utf8"),
            "export const add = (a, b) => a + b\n",
          )
          assert.strictEqual(
            readFileSync(join(repo, "notes.txt"), "utf8"),
            "human draft in progress\n",
          )
          // Recovery ref resolves to a valid commit in Git.
          const recoverySha = git(repo, "rev-parse", "--verify", applied.recoveryRef!)
          assert.isNotEmpty(recoverySha)

          // Alternatives stay available after applying until explicitly cleaned up.
          const afterApply = yield* sessions.compareGroup(groupId)
          assert.strictEqual(afterApply.arena?.decision?.kind, "applied")
          assert.strictEqual(afterApply.arena?.decision?.sessionId, fixer!.id)
          assert.isTrue(afterApply.runs.every((run) => run.session.status !== "ended"))

          // Conflicting parent edit is detected in preview and refused cleanly.
          writeFileSync(join(repo, "math.mjs"), "export const add = (a, b) => a * b\n")
          const conflictPreview = yield* sessions.previewArenaApply(groupId, fixer!.id)
          assert.isFalse(conflictPreview.canApplyCleanly)
          assert.deepStrictEqual(conflictPreview.overlappingFiles, ["math.mjs"])
          const failedApply = yield* Effect.flip(
            sessions.applyArenaRun({
              groupId,
              sessionId: fixer!.id,
              createRecoveryPoint: false,
            }),
          )
          assert.strictEqual(failedApply._tag, "CompareUnavailable")

          // Keeping a run without cleanup preserves alternatives; cleanup ends them when requested.
          const keptOnly = yield* sessions.keepArenaRun({
            groupId,
            sessionId: fixer!.id,
            endOthers: false,
            removeWorktrees: false,
          })
          assert.strictEqual(keptOnly.arena?.decision?.kind, "kept")
          assert.isTrue(keptOnly.runs.every((run) => run.session.status !== "ended"))
        }).pipe(
          Effect.provide(
            services(home, () => {
              call++
              if (call === 1) {
                return [
                  {
                    tool: "Write",
                    input: {
                      file_path: "math.mjs",
                      content: "export const add = (a, b) => a + b\n",
                    },
                  },
                  { text: "Fixed add()" },
                ]
              }
              if (call === 2) {
                return [
                  {
                    tool: "Write",
                    input: { file_path: "math.test.mjs", content: "process.exit(0)\n" },
                  },
                  { text: "Tests pass now" },
                ]
              }
              return [{ hang: true }]
            }),
          ),
        )
      }),
  )

  it.live("combines selected files from multiple candidates into a fresh verified worktree", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({
        "a.mjs": "export const a = 0\n",
        "b.mjs": "export const b = 0\n",
        "both.test.mjs":
          "import { a } from './a.mjs'\nimport { b } from './b.mjs'\nif (a !== 1 || b !== 2) process.exit(1)\n",
      })

      let call = 0
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          checks: [{ name: "unit", command: "node both.test.mjs", autoRun: true }],
        })

        const created = yield* sessions.createGroup({
          projectId: project.id,
          prompt: "Set a=1 and b=2",
          runs: [
            { provider: "claude-code", model: "opus" },
            { provider: "claude-code", model: "sonnet" },
          ],
        })
        const [first, second] = created
        const groupId = first!.groupId!
        yield* waitForStatus(first!.id, "idle")
        yield* waitForStatus(second!.id, "idle")

        const combined = yield* sessions.combineArenaRuns({
          groupId,
          picks: [
            { filePath: "a.mjs", sessionId: first!.id },
            { filePath: "b.mjs", sessionId: second!.id },
          ],
        })
        assert.include(combined.title, "Combined")
        assert.isTrue(combined.inWorktree)
        assert.strictEqual(
          readFileSync(join(combined.worktreePath, "a.mjs"), "utf8"),
          "export const a = 1\n",
        )
        assert.strictEqual(
          readFileSync(join(combined.worktreePath, "b.mjs"), "utf8"),
          "export const b = 2\n",
        )

        const comparison = yield* sessions.compareGroup(groupId)
        assert.strictEqual(comparison.arena?.decision?.kind, "combined")
        assert.strictEqual(comparison.arena?.decision?.sessionId, combined.id)
        assert.deepStrictEqual(
          [...(comparison.arena?.decision?.sourceSessions ?? [])].toSorted(),
          [first!.id, second!.id].toSorted(),
        )
        const combinedEval = comparison.runs.find((r) => r.session.id === combined.id)?.evaluation
        assert.strictEqual(combinedEval?.state, "completed")
        assert.strictEqual(combinedEval?.suites[0]?.comparison, "fixed")
      }).pipe(
        Effect.provide(
          services(home, () => {
            call++
            return call === 1
              ? [
                  { tool: "Write", input: { file_path: "a.mjs", content: "export const a = 1\n" } },
                  { text: "Updated a" },
                ]
              : [
                  { tool: "Write", input: { file_path: "b.mjs", content: "export const b = 2\n" } },
                  { text: "Updated b" },
                ]
          }),
        ),
      )
    }),
  )

  it.live("marks interrupted evaluations across daemon restarts and allows re-verification", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({
        "check.mjs": "process.exit(0)\n",
      })
      const groupId = yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const sql = yield* SqlClient.SqlClient
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          checks: [{ name: "smoke", command: "node check.mjs", autoRun: true }],
        })
        const [a, b] = yield* sessions.createGroup({
          projectId: project.id,
          prompt: "Check restart",
          runs: [
            { provider: "claude-code", model: "opus" },
            { provider: "claude-code", model: "sonnet" },
          ],
        })
        yield* waitForStatus(a!.id, "idle")
        yield* waitForStatus(b!.id, "idle")
        yield* eventually(
          "initial eval complete",
          sessions
            .compareGroup(a!.groupId!)
            .pipe(
              Effect.map((c) =>
                c.arena?.baseline.state === "completed" &&
                c.runs.every((r) => r.evaluation?.state === "completed")
                  ? c
                  : undefined,
              ),
            ),
        )
        yield* sql`UPDATE arena_groups SET baseline_state = 'running' WHERE group_id = ${a!.groupId!}`
        yield* sql`UPDATE arena_evaluations SET state = 'running' WHERE session_id = ${a!.id}`
        return a!.groupId!
      }).pipe(Effect.provide(services(home, () => [{ text: "ok" }])))

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const afterRestart = yield* sessions.compareGroup(groupId)
        assert.strictEqual(afterRestart.arena?.baseline.state, "interrupted")
        assert.isTrue(afterRestart.runs.some((run) => run.evaluation?.state === "interrupted"))
        const reverified = yield* sessions.verifyArena(groupId)
        assert.strictEqual(reverified.arena?.baseline.state, "completed")
        assert.isTrue(reverified.runs.every((run) => run.evaluation?.state === "completed"))
      }).pipe(Effect.provide(services(home, () => [{ text: "ok" }])))
    }),
  )
})
