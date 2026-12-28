import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { GitService } from "../src/services/GitService.ts"
import { git, tempDir, tempRepo } from "./helpers.ts"

const GitLive = GitService.layer.pipe(Layer.provide(NodeServices.layer))

const withGit = <A, E>(body: (git: GitService["Service"]) => Effect.Effect<A, E, never>) =>
  GitService.use(body).pipe(Effect.provide(GitLive))

describe("GitService", () => {
  it.live("reports a directory that is not a repository with a tagged error", () =>
    Effect.gen(function* () {
      const dir = yield* tempDir()
      const error = yield* withGit((service) => Effect.flip(service.repositoryRoot(dir)))
      assert.strictEqual(error._tag, "GitNotARepository")
    }),
  )

  it.live("lists tracked and untracked files, leaving ignored ones out", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo({ "README.md": "# fixture\n", ".gitignore": "dist/\n" })
      mkdirSync(join(repo, "src"))
      mkdirSync(join(repo, "dist"))
      writeFileSync(join(repo, "src", "new file.ts"), "export {}\n")
      writeFileSync(join(repo, "dist", "out.js"), "\n")

      const files = yield* withGit((service) => service.listFiles(repo))
      assert.deepStrictEqual([...files].sort(), [".gitignore", "README.md", "src/new file.ts"])
    }),
  )

  it.live("shows one commit's changes, and refuses what is not a commit", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo({ "README.md": "# fixture\n" })
      writeFileSync(join(repo, "README.md"), "# fixture\n\nMore.\n")
      writeFileSync(join(repo, "new.ts"), "export {}\n")
      git(repo, "add", "-A")
      git(repo, "commit", "-q", "-m", "second")
      const sha = git(repo, "rev-parse", "HEAD").trim()

      const files = yield* withGit((service) => service.commitDiff(repo, sha))
      assert.deepStrictEqual(
        files.map((file) => [file.filePath, file.kind]),
        [
          ["README.md", "modify"],
          ["new.ts", "create"],
        ],
      )
      const bad = yield* withGit((service) => Effect.flip(service.commitDiff(repo, "--all")))
      assert.strictEqual(bad._tag, "GitRefNotFound")
      const missing = yield* withGit((service) => Effect.flip(service.commitDiff(repo, "abcdef12")))
      assert.strictEqual(missing._tag, "GitRefNotFound")
    }),
  )

  it.live("lists branches and marks the current one", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      git(repo, "branch", "feature/one")

      const branches = yield* withGit((service) => service.listBranches(repo))
      assert.deepStrictEqual(
        branches.map((branch) => [branch.name, branch.isCurrent, branch.isRemote]),
        [
          ["feature/one", false, false],
          ["main", true, false],
        ],
      )
      assert.strictEqual(branches[1]?.subject, "initial")
      assert.isAbove(branches[1]?.author.length ?? 0, 0)
      assert.isFalse(Number.isNaN(Date.parse(branches[1]?.committedAt ?? "")))
      assert.match(branches[1]?.commit ?? "", /^[0-9a-f]{7,}$/)
    }),
  )

  it.live("refuses invalid branch names and option-like bases before adding a worktree", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      const home = yield* tempDir()

      yield* withGit((service) =>
        Effect.gen(function* () {
          for (const name of ["", "has space", "--force", "-b", "a..b", "trailing.lock"]) {
            const invalid = yield* Effect.flip(
              service.worktreeAdd(repo, { path: join(home, "w"), branch: name, base: "main" }),
            )
            assert.strictEqual(invalid._tag, "GitInvalidBranchName", `name: ${name}`)
          }

          const optionLike = yield* Effect.flip(
            service.worktreeAdd(repo, { path: join(home, "w"), branch: "ok", base: "--all" }),
          )
          assert.strictEqual(optionLike._tag, "GitRefNotFound")
        }),
      )
      assert.strictEqual(git(repo, "branch", "--list").trim(), "* main")
      assert.isFalse(existsSync(join(home, "w")))
    }),
  )

  it.live("passes arguments to git verbatim, never through a shell", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      const home = yield* tempDir()
      const marker = join(repo, "pwned")
      const name = `x;touch${"$"}{IFS}pwned&&touch${"$"}{IFS}pwned`

      yield* withGit((service) =>
        service.worktreeAdd(repo, { path: join(home, "w"), branch: name, base: "main" }),
      )

      assert.include(git(repo, "branch", "--list", "--format=%(refname:short)"), name)
      assert.isFalse(existsSync(marker))
    }),
  )

  it.live("reports a clean status with the current branch", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      const status = yield* withGit((service) => service.status(repo))
      assert.deepStrictEqual(status, {
        branch: "main",
        upstream: null,
        ahead: 0,
        behind: 0,
        entries: [],
      })
    }),
  )

  it.live("parses modified, staged, untracked, deleted and renamed entries", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo({
        "modified.txt": "one\n",
        "staged.txt": "one\n",
        "deleted.txt": "bye\n",
        "old name.txt": "a file that will be renamed, long enough to be detected\n",
      })
      writeFileSync(join(repo, "modified.txt"), "two\n")
      writeFileSync(join(repo, "staged.txt"), "two\n")
      git(repo, "add", "staged.txt")
      rmSync(join(repo, "deleted.txt"))
      renameSync(join(repo, "old name.txt"), join(repo, "new name.txt"))
      git(repo, "add", "--all", "old name.txt", "new name.txt")
      writeFileSync(join(repo, "untracked file.txt"), "new\n")

      const status = yield* withGit((service) => service.status(repo))
      const byPath = new Map(status.entries.map((entry) => [entry.path, entry]))

      assert.deepInclude(byPath.get("modified.txt"), {
        kind: "modified",
        staged: false,
        unstaged: true,
      })
      assert.deepInclude(byPath.get("staged.txt"), {
        kind: "modified",
        staged: true,
        unstaged: false,
      })
      assert.deepInclude(byPath.get("deleted.txt"), { kind: "deleted", unstaged: true })
      assert.deepInclude(byPath.get("new name.txt"), {
        kind: "renamed",
        previousPath: "old name.txt",
        staged: true,
      })
      assert.deepInclude(byPath.get("untracked file.txt"), { kind: "untracked", staged: false })
      assert.strictEqual(status.entries.length, 5)
    }),
  )

  it.live("diffs the working tree, including untracked files, as hunks", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo({ "app.ts": "const a = 1\nconst b = 2\nconst c = 3\n" })
      writeFileSync(join(repo, "app.ts"), "const a = 1\nconst b = 20\nconst c = 3\n")
      writeFileSync(join(repo, "fresh.ts"), "export const fresh = true\n")

      const diff = yield* withGit((service) => service.diff(repo))
      assert.strictEqual(diff.base, "HEAD")
      assert.deepStrictEqual(
        diff.files.map((file) => [file.filePath, file.kind]),
        [
          ["app.ts", "modify"],
          ["fresh.ts", "create"],
        ],
      )
      assert.deepStrictEqual(diff.files[0]?.hunks[0]?.lines, [
        " const a = 1",
        "-const b = 2",
        "+const b = 20",
        " const c = 3",
      ])
      assert.deepStrictEqual(diff.files[1]?.hunks[0]?.lines, ["+export const fresh = true"])
    }),
  )

  it.live("returns an empty diff for a clean tree", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      const diff = yield* withGit((service) => service.diff(repo))
      assert.deepStrictEqual(diff.files, [])
    }),
  )

  it.live("adds a worktree on a new branch and leaves the original copy untouched", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo({ "README.md": "# fixture\n" })
      const home = yield* tempDir()
      const worktree = join(home, "worktrees", "p1", "s1")

      yield* withGit((service) =>
        Effect.gen(function* () {
          yield* service.worktreeAdd(repo, {
            path: worktree,
            branch: "humanity/abc123-fix-bug",
            base: "main",
          })

          assert.strictEqual(readFileSync(join(worktree, "README.md"), "utf8"), "# fixture\n")
          assert.strictEqual(yield* service.currentBranch(worktree), "humanity/abc123-fix-bug")

          assert.strictEqual(yield* service.currentBranch(repo), "main")
          assert.deepStrictEqual((yield* service.status(repo)).entries, [])

          const listed = yield* service.worktreeList(repo)
          assert.strictEqual(listed.length, 2)
          assert.strictEqual(listed[1]?.branch, "humanity/abc123-fix-bug")

          writeFileSync(join(worktree, "README.md"), "# changed by the agent\n")
          assert.strictEqual((yield* service.status(worktree)).entries.length, 1)
          assert.deepStrictEqual((yield* service.status(repo)).entries, [])
          assert.strictEqual(readFileSync(join(repo, "README.md"), "utf8"), "# fixture\n")

          const hash = yield* service.commit(worktree, "agent: update readme")
          assert.match(hash, /^[0-9a-f]{7,}$/)
          assert.deepStrictEqual((yield* service.status(worktree)).entries, [])
          assert.strictEqual(git(repo, "log", "-1", "--format=%s", "main").trim(), "initial")

          yield* service.worktreeRemove(repo, worktree)
          assert.isFalse(existsSync(worktree))
          assert.strictEqual((yield* service.worktreeList(repo)).length, 1)
          assert.strictEqual(
            git(repo, "log", "-1", "--format=%s", "humanity/abc123-fix-bug").trim(),
            "agent: update readme",
          )
        }),
      )
    }),
  )

  it.live("removes a worktree that a program is still working in for a moment", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      const home = yield* tempDir()
      const worktree = join(home, "wt")

      yield* withGit((service) =>
        Effect.gen(function* () {
          yield* service.worktreeAdd(repo, { path: worktree, branch: "session", base: "main" })
          const program = spawn(
            process.execPath,
            ["-e", "console.log('started'); setTimeout(() => {}, 700)"],
            { cwd: worktree },
          )
          yield* Effect.promise(() => once(program.stdout, "data"))

          yield* service.worktreeRemove(repo, worktree)
          assert.isFalse(existsSync(worktree))
          assert.strictEqual((yield* service.worktreeList(repo)).length, 1)
        }),
      )
    }),
  )

  it.live("leaves a folder alone when git never knew it as a worktree", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      const folder = yield* tempDir()
      writeFileSync(join(folder, "mine.txt"), "keep")

      const refused = yield* withGit((service) => Effect.flip(service.worktreeRemove(repo, folder)))
      assert.strictEqual(refused._tag, "GitCommandFailed")
      assert.strictEqual(readFileSync(join(folder, "mine.txt"), "utf8"), "keep")
    }),
  )

  it.live("refuses to add a worktree for an existing branch or a missing base", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      const home = yield* tempDir()

      yield* withGit((service) =>
        Effect.gen(function* () {
          const exists = yield* Effect.flip(
            service.worktreeAdd(repo, { path: join(home, "a"), branch: "main", base: "main" }),
          )
          assert.strictEqual(exists._tag, "GitBranchExists")

          const missing = yield* Effect.flip(
            service.worktreeAdd(repo, { path: join(home, "b"), branch: "ok", base: "nope" }),
          )
          assert.strictEqual(missing._tag, "GitRefNotFound")
        }),
      )
      assert.isFalse(existsSync(join(home, "a")))
      assert.isFalse(existsSync(join(home, "b")))
    }),
  )

  it.live("checks out a branch inside a worktree", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      const home = yield* tempDir()
      const worktree = join(home, "wt")
      git(repo, "branch", "other")

      yield* withGit((service) =>
        Effect.gen(function* () {
          yield* service.worktreeAdd(repo, { path: worktree, branch: "session", base: "main" })
          yield* service.checkout(worktree, "other")
          assert.strictEqual(yield* service.currentBranch(worktree), "other")
          assert.strictEqual(yield* service.currentBranch(repo), "main")

          const invalid = yield* Effect.flip(service.checkout(worktree, "--detach"))
          assert.strictEqual(invalid._tag, "GitInvalidBranchName")
          yield* service.worktreeRemove(repo, worktree)
        }),
      )
    }),
  )

  it.live("derives the default branch and the GitHub remote", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      git(repo, "remote", "add", "origin", "https://github.com/acme/widgets.git")

      yield* withGit((service) =>
        Effect.gen(function* () {
          assert.strictEqual(yield* service.defaultBranch(repo), "main")
          assert.strictEqual(yield* service.originUrl(repo), "https://github.com/acme/widgets.git")
        }),
      )
    }),
  )
})

describe("GitService commits and pushes", () => {
  it.live("commits only the files it is given, untracked and deleted ones included", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo({ "README.md": "# fixture\n", "a.txt": "a\n", "b.txt": "b\n" })
      writeFileSync(join(repo, "a.txt"), "a changed\n")
      rmSync(join(repo, "b.txt"))
      writeFileSync(join(repo, "c.txt"), "new\n")
      writeFileSync(join(repo, "README.md"), "# left out\n")

      yield* withGit((service) => service.commit(repo, "pick some", ["a.txt", "b.txt", "c.txt"]))

      const committed = git(repo, "show", "--name-status", "--format=", "HEAD")
        .trim()
        .split("\n")
        .sort()
      assert.deepStrictEqual(committed, ["A\tc.txt", "D\tb.txt", "M\ta.txt"])
      assert.strictEqual(git(repo, "status", "--porcelain").trim(), "M README.md")
    }),
  )

  it.live("reads a file name as itself, never as a pattern", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      writeFileSync(join(repo, "a.ts"), "a\n")
      writeFileSync(join(repo, "b.ts"), "b\n")

      const error = yield* withGit((service) => Effect.flip(service.commit(repo, "glob", ["*.ts"])))
      assert.strictEqual(error._tag, "GitCommandFailed")
      assert.strictEqual(git(repo, "rev-list", "--count", "HEAD").trim(), "1")
    }),
  )

  it.live("lists a branch's own commits, newest first, whatever is checked out", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      git(repo, "checkout", "--quiet", "-b", "feat/log")
      for (const name of ["a", "b", "c"]) {
        writeFileSync(join(repo, `${name}.txt`), `${name}\n`)
        git(repo, "add", "--all")
        git(repo, "commit", "--quiet", "--message", `add ${name}`)
      }
      git(repo, "checkout", "--quiet", "main")

      yield* withGit((service) =>
        Effect.gen(function* () {
          const own = yield* service.log(repo, "refs/heads/feat/log", {
            exclude: "main",
            limit: 2,
          })
          assert.deepStrictEqual(
            own.commits.map((commit) => commit.subject),
            ["add c", "add b"],
          )
          assert.isTrue(own.more)
          assert.match(own.commits[0]?.hash ?? "", /^[0-9a-f]{40}$/)
          assert.isTrue((own.commits[0]?.hash ?? "").startsWith(own.commits[0]?.shortHash ?? "-"))
          assert.isFalse(Number.isNaN(Date.parse(own.commits[0]?.committedAt ?? "")))
          assert.deepInclude(own.commits[0], { files: 1, insertions: 1, deletions: 0 })

          assert.deepStrictEqual(
            yield* service.commitsNotIn(repo, "refs/heads/feat/log", "main", 10),
            git(repo, "rev-list", "main..feat/log").trim().split("\n"),
          )
          assert.deepStrictEqual(yield* service.commitsNotIn(repo, "main", "feat/log", 10), [])
          const ahead = git(repo, "rev-list", "main..feat/log").trim().split("\n")
          assert.strictEqual(
            yield* service.countCommits(repo, "refs/heads/feat/log", ["main"]),
            ahead.length,
          )
          assert.strictEqual(
            yield* service.countCommits(repo, "refs/heads/feat/log", ["main", ahead[1] ?? ""]),
            1,
          )
          assert.strictEqual(yield* service.countCommits(repo, "main", ["feat/log"]), 0)
          assert.deepStrictEqual(yield* service.pushedBranches(repo, []), new Set())
          assert.deepStrictEqual(yield* service.pushedBranches(repo, ["feat/log"]), new Set())
          git(repo, "update-ref", "refs/remotes/origin/feat/log", "refs/heads/feat/log")
          assert.deepStrictEqual(
            yield* service.pushedBranches(repo, ["feat/log", "main"]),
            new Set(["feat/log"]),
          )
          assert.deepStrictEqual(
            (yield* service.diffRange(repo, "main", "refs/heads/feat/log")).map(
              ({ filePath, kind, hunks }) => ({ filePath, kind, lines: hunks[0]?.lines }),
            ),
            ["a", "b", "c"].map((name) => ({
              filePath: `${name}.txt`,
              kind: "create" as const,
              lines: [`+${name}`],
            })),
          )

          const latest = yield* service.log(repo, "main", { limit: 10 })
          assert.deepStrictEqual(
            latest.commits.map((commit) => commit.subject),
            ["initial"],
          )
          assert.isFalse(latest.more)

          assert.isTrue(yield* service.hasCommit(repo, "feat/log"))
          assert.isFalse(yield* service.hasCommit(repo, "origin/main"))
          const missing = yield* Effect.flip(service.log(repo, "nope", { limit: 1 }))
          assert.strictEqual(missing._tag, "GitRefNotFound")
          const option = yield* Effect.flip(
            service.log(repo, "main", { exclude: "--all", limit: 1 }),
          )
          assert.strictEqual(option._tag, "GitRefNotFound")
        }),
      )
    }),
  )

  it.live("pushes a branch to origin and makes it the upstream", () =>
    Effect.gen(function* () {
      const remote = yield* tempDir("humanity-remote-")
      git(remote, "init", "--quiet", "--bare", "--initial-branch=main")
      const repo = yield* tempRepo()
      git(repo, "remote", "add", "origin", remote)
      git(repo, "checkout", "--quiet", "-b", "feat/push")
      writeFileSync(join(repo, "a.txt"), "a\n")
      git(repo, "add", "--all")
      git(repo, "commit", "--quiet", "--message", "feat")

      yield* withGit((service) => service.push(repo, "feat/push"))

      assert.strictEqual(
        git(remote, "rev-parse", "refs/heads/feat/push").trim(),
        git(repo, "rev-parse", "HEAD").trim(),
      )
      const status = yield* withGit((service) => service.status(repo))
      assert.strictEqual(status.upstream, "origin/feat/push")
      assert.strictEqual(status.ahead, 0)
    }),
  )
})
