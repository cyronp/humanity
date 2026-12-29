import { assert, describe, it } from "@effect/vitest"
import { DEFAULT_PROJECT_SETTINGS } from "@humanity/contracts"
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Effect } from "effect"
import {
  attributeSuiteCause,
  MergeSimulator,
  narrowSubsetsOf,
} from "../src/services/MergeSimulator.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { git } from "./helpers.ts"
import { addProject, eventually, services, setup } from "./sessionHelpers.ts"

describe("merge simulator helpers", () => {
  it("attributes suite failures accurately without guessing", () => {
    assert.strictEqual(
      attributeSuiteCause({
        combinedOutcome: "passed",
        baselineOutcome: "passed",
        individualOutcomes: [],
      }),
      "passed",
    )
    assert.strictEqual(
      attributeSuiteCause({
        combinedOutcome: "failed",
        baselineOutcome: "failed",
        individualOutcomes: [
          { branch: "a", outcome: "passed" },
          { branch: "b", outcome: "passed" },
        ],
      }),
      "baseline_failure",
    )
    assert.strictEqual(
      attributeSuiteCause({
        combinedOutcome: "failed",
        baselineOutcome: "passed",
        individualOutcomes: [
          { branch: "a", outcome: "passed" },
          { branch: "b", outcome: "passed" },
        ],
      }),
      "combination_only",
    )
    assert.strictEqual(
      attributeSuiteCause({
        combinedOutcome: "failed",
        baselineOutcome: "passed",
        individualOutcomes: [
          { branch: "a", outcome: "failed" },
          { branch: "b", outcome: "passed" },
        ],
      }),
      "branch_failure",
    )
    assert.strictEqual(
      attributeSuiteCause({
        combinedOutcome: "failed",
        baselineOutcome: "passed",
        individualOutcomes: [
          { branch: "a", outcome: null },
          { branch: "b", outcome: "passed" },
        ],
      }),
      "unknown",
    )
  })

  it("generates single-branch subsets for 2 branches and pairs for 3+ branches", () => {
    const mk = (branch: string) => ({
      branch,
      commit: "abc",
      sessionId: null,
      uncommittedFiles: [],
    })
    assert.deepStrictEqual(
      narrowSubsetsOf([mk("a"), mk("b")]).map((s) => s.map((x) => x.branch)),
      [["a"], ["b"]],
    )
    assert.deepStrictEqual(
      narrowSubsetsOf([mk("a"), mk("b"), mk("c")]).map((s) => s.map((x) => x.branch)),
      [
        ["a", "b"],
        ["a", "c"],
        ["b", "c"],
      ],
    )
  })
})

describe("MergeSimulator", () => {
  it.live(
    "catches combination-only integration failure when both branches pass alone and leaves all branches and working files untouched",
    () =>
      Effect.gen(function* () {
        const { home, repo } = yield* setup({
          "api.mjs": "export const greet = (name) => `hi ${name}`\n",
          "caller1.mjs":
            "import { greet } from './api.mjs'\nexport const run = () => greet('one')\n",
          "check.mjs": [
            "import { readdirSync } from 'node:fs'",
            "const files = readdirSync('.').filter((f) => f.startsWith('caller') && f.endsWith('.mjs')).sort()",
            "for (const file of files) {",
            "  const mod = await import(`./${file}`)",
            "  if (typeof mod.run() !== 'string') throw new Error(`bad ${file}`)",
            "}",
          ].join("\n"),
          "notes.txt": "base\n",
        })

        const mainBranch = git(repo, "branch", "--show-current").trim()
        const mainTip = git(repo, "rev-parse", "HEAD").trim()

        // Branch 1: renames API greet -> welcome and updates existing caller1.
        git(repo, "checkout", "-b", "feat/rename-api")
        writeFileSync(join(repo, "api.mjs"), "export const welcome = (name) => `welcome ${name}`\n")
        writeFileSync(
          join(repo, "caller1.mjs"),
          "import { welcome } from './api.mjs'\nexport const run = () => welcome('one')\n",
        )
        git(repo, "add", "-A")
        git(repo, "commit", "-m", "rename greet to welcome")
        const renameTip = git(repo, "rev-parse", "HEAD").trim()

        // Branch 2: adds a new caller using old API in a different file.
        git(repo, "checkout", mainBranch)
        git(repo, "checkout", "-b", "feat/new-caller")
        writeFileSync(
          join(repo, "caller2.mjs"),
          "import { greet } from './api.mjs'\nexport const run = () => greet('two')\n",
        )
        git(repo, "add", "-A")
        git(repo, "commit", "-m", "add caller2 using greet")
        const callerTip = git(repo, "rev-parse", "HEAD").trim()

        // Return to main and leave an uncommitted draft file.
        git(repo, "checkout", mainBranch)
        writeFileSync(join(repo, "notes.txt"), "uncommitted human edit\n")

        yield* Effect.gen(function* () {
          const projects = yield* ProjectService
          const simulator = yield* MergeSimulator
          const project = yield* addProject(repo)
          yield* projects.setSettings(project.id, {
            ...DEFAULT_PROJECT_SETTINGS,
            checks: [{ name: "integration", command: "node check.mjs", autoRun: true }],
          })

          const candidates = yield* simulator.candidates(project.id)
          const mainCandidate = candidates.find((c) => c.branch === mainBranch)
          assert.deepStrictEqual(mainCandidate?.uncommittedFiles, ["notes.txt"])

          const started = yield* simulator.run({
            projectId: project.id,
            targetBranch: mainBranch,
            branches: ["feat/rename-api", "feat/new-caller"],
            runChecks: true,
          })

          const finished = yield* eventually(
            "merge simulation to finish",
            simulator
              .list(project.id)
              .pipe(
                Effect.map((items) =>
                  items.find((item) => item.id === started.id && item.status !== "running"),
                ),
              ),
          )

          // Git merged both cleanly, but the combined integration check caught the API mismatch!
          assert.strictEqual(finished.status, "checks_failed")
          assert.isFalse(finished.stale)
          assert.deepStrictEqual(finished.targetUncommittedFiles, ["notes.txt"])
          assert.deepStrictEqual(
            finished.steps.map((s) => [s.branch, s.outcome]),
            [
              ["feat/rename-api", "merged"],
              ["feat/new-caller", "merged"],
            ],
          )
          assert.strictEqual(finished.suites[0]?.result.outcome, "failed")
          assert.strictEqual(finished.suites[0]?.baselineOutcome, "passed")
          // Without individual runs yet, cause is honestly marked "unknown".
          assert.strictEqual(finished.suites[0]?.cause, "unknown")

          // Narrowing tests both branches individually -> both pass alone -> cause becomes "combination_only"!
          const narrowed = yield* simulator.narrow(finished.id)
          assert.lengthOf(narrowed.combinations, 3)
          assert.deepStrictEqual(
            narrowed.combinations.map((c) => [c.branches, c.status]),
            [
              [["feat/rename-api", "feat/new-caller"], "checks_failed"],
              [["feat/rename-api"], "passed"],
              [["feat/new-caller"], "passed"],
            ],
          )
          assert.strictEqual(narrowed.suites[0]?.cause, "combination_only")

          // Verify original branch tips, checkout branch, and working files are completely untouched.
          assert.strictEqual(git(repo, "branch", "--show-current").trim(), mainBranch)
          assert.strictEqual(git(repo, "rev-parse", mainBranch).trim(), mainTip)
          assert.strictEqual(git(repo, "rev-parse", "feat/rename-api").trim(), renameTip)
          assert.strictEqual(git(repo, "rev-parse", "feat/new-caller").trim(), callerTip)
          assert.strictEqual(
            readFileSync(join(repo, "notes.txt"), "utf8"),
            "uncommitted human edit\n",
          )

          // No detached merge-sim worktrees leaked.
          const simDir = join(home, "worktrees", project.id, "merge-sim")
          assert.isTrue(!existsSync(simDir) || readdirSync(simDir).length === 0)
        }).pipe(Effect.provide(services(home, () => [{ text: "ok" }])))
      }),
  )

  it.live(
    "reports Git conflicts, invalidates stale simulations when heads move, and supports cancellation",
    () =>
      Effect.gen(function* () {
        const { home, repo } = yield* setup({ "shared.txt": "line 1\n" })
        const mainBranch = git(repo, "branch", "--show-current").trim()

        git(repo, "checkout", "-b", "branch-a")
        writeFileSync(join(repo, "shared.txt"), "change from A\n")
        git(repo, "add", "-A")
        git(repo, "commit", "-m", "edit A")

        git(repo, "checkout", mainBranch)
        git(repo, "checkout", "-b", "branch-b")
        writeFileSync(join(repo, "shared.txt"), "change from B\n")
        git(repo, "add", "-A")
        git(repo, "commit", "-m", "edit B")

        git(repo, "checkout", mainBranch)
        git(repo, "checkout", "-b", "branch-clean")
        writeFileSync(join(repo, "clean.txt"), "ok\n")
        git(repo, "add", "-A")
        git(repo, "commit", "-m", "clean")
        git(repo, "checkout", mainBranch)

        yield* Effect.gen(function* () {
          const projects = yield* ProjectService
          const simulator = yield* MergeSimulator
          const project = yield* addProject(repo)

          // 1. Conflict detection
          const started = yield* simulator.run({
            projectId: project.id,
            targetBranch: mainBranch,
            branches: ["branch-a", "branch-b"],
            runChecks: false,
          })
          const conflict = yield* eventually(
            "conflict simulation",
            simulator
              .list(project.id)
              .pipe(
                Effect.map((items) =>
                  items.find((item) => item.id === started.id && item.status !== "running"),
                ),
              ),
          )
          assert.strictEqual(conflict.status, "conflict")
          assert.deepStrictEqual(conflict.steps[0]?.outcome, "merged")
          assert.deepStrictEqual(conflict.steps[1]?.outcome, "conflict")
          assert.deepStrictEqual(conflict.steps[1]?.conflictingFiles, ["shared.txt"])
          assert.isFalse(conflict.stale)

          // 2. Moving a branch head invalidates the simulation preview
          git(repo, "checkout", "branch-a")
          writeFileSync(join(repo, "extra.txt"), "moved\n")
          git(repo, "add", "-A")
          git(repo, "commit", "-m", "move branch-a")
          git(repo, "checkout", mainBranch)

          const afterMove = (yield* simulator.list(project.id)).find((i) => i.id === conflict.id)
          assert.isTrue(afterMove?.stale)
          assert.deepStrictEqual(afterMove?.movedBranches, ["branch-a"])

          // 3. Cancellation stops a running simulation and cleans up its detached worktree
          yield* projects.setSettings(project.id, {
            ...DEFAULT_PROJECT_SETTINGS,
            checks: [
              { name: "slow", command: 'node -e "setTimeout(() => {}, 15000)"', autoRun: true },
            ],
          })
          const slow = yield* simulator.run({
            projectId: project.id,
            targetBranch: mainBranch,
            branches: ["branch-a", "branch-clean"],
            runChecks: true,
          })
          const cancelled = yield* simulator.cancel(slow.id)
          assert.strictEqual(cancelled.status, "cancelled")
          const simDir = join(home, "worktrees", project.id, "merge-sim")
          assert.isTrue(!existsSync(simDir) || readdirSync(simDir).length === 0)
        }).pipe(Effect.provide(services(home, () => [{ text: "ok" }])))
      }),
  )
})
