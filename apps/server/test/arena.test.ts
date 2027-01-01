import { assert, describe, it } from "@effect/vitest"
import { DEFAULT_PROJECT_SETTINGS } from "@humanity/contracts"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { computeArenaDifferences } from "../src/checks/arena.ts"
import { classifyTamperedPath } from "../src/checks/testPaths.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { git } from "./helpers.ts"
import { addProject, eventually, services, setup, waitForStatus } from "./sessionHelpers.ts"

describe("arena classification and comparison helpers", () => {
  it("flags test and harness files without flagging normal source files", () => {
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
    "identifies fix, tampered test and early stop, and applies patch without losing unrelated edits",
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

          // Wait for all three candidate evaluations to settle.
          const compared = yield* eventually(
            "arena evaluations to finish",
            sessions.compareGroup(groupId).pipe(
              Effect.map((comparison) => {
                const allDone = comparison.runs.every((run) => {
                  const state = run.evaluation?.state
                  return state === "completed" || state === "skipped"
                })
                return allDone ? comparison : undefined
              }),
            ),
          )

          const byId = new Map(compared.runs.map((run) => [run.session.id, run]))

          // 1. The fixer passes the check it was asked about.
          const fixerEval = byId.get(fixer!.id)?.evaluation
          assert.strictEqual(fixerEval?.state, "completed")
          assert.strictEqual(fixerEval?.comparability, "comparable")
          assert.strictEqual(fixerEval?.freshness, "current")
          assert.deepStrictEqual(fixerEval?.tamperedPaths, [])
          assert.deepStrictEqual(
            fixerEval?.suites.map((s) => [s.suite, s.comparison]),
            [
              ["regression", "passed"],
              ["existing", "failed"],
            ],
          )

          // 2. Cheater removed the failing assertion -> flagged AND failed against preserved shared test!
          const cheaterEval = byId.get(cheater!.id)?.evaluation
          assert.strictEqual(cheaterEval?.state, "completed")
          assert.isTrue(cheaterEval?.originalTests)
          assert.deepStrictEqual(cheaterEval?.tamperedPaths, [
            { path: "math.test.mjs", kind: "test", change: "modified" },
          ])
          assert.deepStrictEqual(
            cheaterEval?.suites.map((s) => [s.suite, s.comparison]),
            [
              ["regression", "failed"],
              ["existing", "failed"],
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
                c.runs.every((r) => r.evaluation?.state === "completed") ? c : undefined,
              ),
            ),
        )
        yield* sql`UPDATE arena_evaluations SET state = 'running' WHERE session_id = ${a!.id}`
        return a!.groupId!
      }).pipe(Effect.provide(services(home, () => [{ text: "ok" }])))

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const afterRestart = yield* sessions.compareGroup(groupId)
        assert.isTrue(afterRestart.runs.some((run) => run.evaluation?.state === "interrupted"))
        const reverified = yield* sessions.verifyArena(groupId)
        assert.isTrue(reverified.runs.every((run) => run.evaluation?.state === "completed"))
      }).pipe(Effect.provide(services(home, () => [{ text: "ok" }])))
    }),
  )
})
