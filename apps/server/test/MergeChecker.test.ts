import { assert, describe, it } from "@effect/vitest"
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Effect } from "effect"
import { MergeChecker } from "../src/services/MergeChecker.ts"
import { git } from "./helpers.ts"
import { addProject, services, setup } from "./sessionHelpers.ts"

describe("checking whether branches merge", () => {
  it.live("names the conflict, and leaves the branches and your files as they are", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "shared.txt": "line 1\n", "notes.txt": "base\n" })
      const main = git(repo, "branch", "--show-current").trim()
      const branchWith = (name: string, file: string, content: string) => {
        git(repo, "checkout", "-b", name, main)
        writeFileSync(join(repo, file), content)
        git(repo, "add", "-A")
        git(repo, "commit", "-m", name)
        git(repo, "checkout", main)
      }
      branchWith("branch-a", "shared.txt", "change from A\n")
      branchWith("branch-b", "shared.txt", "change from B\n")
      branchWith("branch-clean", "clean.txt", "ok\n")
      writeFileSync(join(repo, "notes.txt"), "not committed\n")
      const refs = git(repo, "for-each-ref")

      yield* Effect.gen(function* () {
        const merges = yield* MergeChecker
        const project = yield* addProject(repo)
        const check = (...branches: ReadonlyArray<string>) =>
          merges.check({ projectId: project.id, targetBranch: main, branches })

        const clean = yield* check("branch-a", "branch-clean")
        assert.deepStrictEqual(
          clean.steps.map((step) => [step.branch, step.outcome]),
          [
            ["branch-a", "merged"],
            ["branch-clean", "merged"],
          ],
        )
        assert.deepStrictEqual(clean.targetUncommittedFiles, ["notes.txt"])

        const conflict = yield* check("branch-a", "branch-b", "branch-clean")
        assert.deepStrictEqual(
          conflict.steps.map((step) => [step.branch, step.outcome, step.conflictingFiles]),
          [
            ["branch-a", "merged", []],
            ["branch-b", "conflict", ["shared.txt"]],
            ["branch-clean", "skipped", []],
          ],
        )

        const gone = yield* Effect.flip(check("branch-a", "no-such-branch"))
        assert.strictEqual(gone._tag, "MergeCheckUnavailable")
        const itself = yield* Effect.flip(check(main))
        assert.strictEqual(itself._tag, "MergeCheckUnavailable")

        assert.strictEqual(git(repo, "for-each-ref"), refs)
        assert.strictEqual(git(repo, "branch", "--show-current").trim(), main)
        assert.strictEqual(readFileSync(join(repo, "notes.txt"), "utf8"), "not committed\n")
        assert.lengthOf(git(repo, "worktree", "list").trim().split("\n"), 1)
        const folder = join(home, "worktrees", project.id, "merge-sim")
        assert.isTrue(!existsSync(folder) || readdirSync(folder).length === 0)
      }).pipe(Effect.provide(services(home, () => [{ text: "ok" }])))
    }),
  )
})
