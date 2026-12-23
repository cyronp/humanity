import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { GitService } from "../src/services/GitService.ts"
import { scanUncommitted, scanUnpushed } from "../src/services/secretScan.ts"
import { git, tempDir, tempRepo } from "./helpers.ts"

const KEY = 'export const key = "AKIAIOSFODNN7EXAMPLE"\n'

const gitLayer = GitService.layer.pipe(Layer.provideMerge(NodeServices.layer))

const commit = (repo: string, file: string, text: string) => {
  writeFileSync(join(repo, file), text)
  git(repo, "add", "-A")
  git(repo, "commit", "--quiet", "-m", `add ${file}`)
}

const files = (findings: ReadonlyArray<{ readonly file: string; readonly kind: string }>) =>
  findings.map(({ file, kind }) => [file, kind])

const FOUND = [["config.ts", "AWS access key"]]
const UNREAD = [["All changes", "Not scanned"]]

const unpushed = (repo: string, branch = "main") =>
  Effect.flatMap(GitService, (service) => scanUnpushed(service, repo, branch, []))

describe("scanUnpushed", () => {
  it.live("scans everything on a first push, when the remote has no branch yet", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      assert.deepStrictEqual(files(yield* unpushed(repo)), [])
      commit(repo, "config.ts", KEY)
      assert.deepStrictEqual(files(yield* unpushed(repo)), FOUND)
    }).pipe(Effect.provide(gitLayer)),
  )

  it.live("scans only what the remote does not have", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      commit(repo, "config.ts", KEY)
      git(repo, "update-ref", "refs/remotes/origin/main", "HEAD")
      assert.deepStrictEqual(files(yield* unpushed(repo)), [])
      git(repo, "checkout", "--quiet", "-b", "feat/login")
      commit(repo, "b.txt", "plain\n")
      assert.deepStrictEqual(files(yield* unpushed(repo, "feat/login")), [])
      commit(repo, "config.ts", `${KEY}${KEY.replace("EXAMPLE", "EXAMPLF")}`)
      assert.deepStrictEqual(files(yield* unpushed(repo, "feat/login")), FOUND)
    }).pipe(Effect.provide(gitLayer)),
  )

  it.live("says so when git cannot read the changes", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo()
      const service = yield* GitService
      const broken = {
        ...service,
        exec: (cwd: string) => service.exec(cwd, ["diff", "no-such-ref", "--"]),
      } as GitService["Service"]
      assert.deepStrictEqual(files(yield* scanUnpushed(broken, repo, "main", [])), UNREAD)
      assert.deepStrictEqual(files(yield* scanUncommitted(broken, repo, undefined, [])), UNREAD)
    }).pipe(Effect.provide(gitLayer)),
  )
})

describe("scanUncommitted", () => {
  it.live("reads a repository without a commit yet", () =>
    Effect.gen(function* () {
      const repo = yield* tempDir()
      git(repo, "init", "--quiet", "--initial-branch=main")
      writeFileSync(join(repo, "config.ts"), KEY)
      const scan = Effect.flatMap(GitService, (service) =>
        scanUncommitted(service, repo, undefined, []),
      )
      assert.deepStrictEqual(files(yield* scan), FOUND)
      git(repo, "add", "-A")
      assert.deepStrictEqual(files(yield* scan), FOUND)
      rmSync(join(repo, "config.ts"))
      git(repo, "add", "-A")
      assert.deepStrictEqual(files(yield* scan), [])
    }).pipe(Effect.provide(gitLayer)),
  )
})
