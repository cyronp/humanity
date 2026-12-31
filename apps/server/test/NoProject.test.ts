import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { type Autonomy, NO_PROJECT_ID } from "@humanity/contracts"
import { Effect, Layer, Ref, type Scope } from "effect"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { FakeAgentLog, type FakeScript, type FakeStep } from "../src/agent/AgentRunnerFake.ts"
import { ServerConfig } from "../src/ServerConfig.ts"
import { ApprovalService } from "../src/services/ApprovalService.ts"
import { FilesService } from "../src/services/FilesService.ts"
import { GitService } from "../src/services/GitService.ts"
import { folderFromShell, repositoriesOf } from "../src/services/plainFolder.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { git, tempDir, tempRepo } from "./helpers.ts"
import { contents, eventually, services, waitForStatus } from "./sessionHelpers.ts"

const gitLayer = GitService.layer.pipe(Layer.provideMerge(NodeServices.layer))

type Daemon = Layer.Success<ReturnType<typeof services>>

const SECRET = `TOKEN = "ghp_${"a1B2c3D4e5F6".repeat(3)}"\n`

const run = (command: string): FakeStep => ({ tool: "Bash", input: { command } })
const write = (path: string): FakeStep => ({
  tool: "Write",
  input: { file_path: path, content: "found\n" },
})

const withDaemon = <A, E>(
  script: FakeScript,
  test: Effect.Effect<A, E, Daemon | Scope.Scope>,
  prepare: (home: string) => void = () => undefined,
) =>
  Effect.gen(function* () {
    const home = yield* tempDir()
    prepare(home)
    return yield* test.pipe(Effect.provide(services(home, script)))
  })

const start = (prompt = "Look around", autonomy?: Autonomy) =>
  SessionService.use((sessions) => sessions.create({ projectId: NO_PROJECT_ID, prompt, autonomy }))

const askedOrDone = (sessionId: string) =>
  eventually(
    "the thread to ask or stop",
    Effect.gen(function* () {
      const { approvals, session } = yield* contents(sessionId)
      const asked = approvals.flatMap((approval) =>
        approval._tag === "confirmation" ? [approval.confirmation] : [],
      )[0]
      if (asked !== undefined) return asked
      return session.status === "idle" ? null : undefined
    }),
  )

describe("a thread without a project", () => {
  it.live("starts in an empty folder of its own, with no branch and in the usual mode", () =>
    withDaemon(
      () => [{ text: "Done." }],
      Effect.gen(function* () {
        const config = yield* ServerConfig
        const preferences = yield* PreferencesService
        const sessions = yield* SessionService
        const first = yield* start()
        yield* waitForStatus(first.id, "idle")
        assert.strictEqual(first.autonomy, "auto")
        assert.strictEqual(first.branch, "")
        assert.isFalse(first.inWorktree)
        assert.strictEqual(dirname(first.worktreePath), config.threadsDir)
        assert.strictEqual(basename(first.worktreePath), `look-around-${first.id.slice(0, 8)}`)

        yield* preferences.setPinnedDefaults({
          ...(yield* preferences.pinnedDefaults),
          autonomy: "accept_edits",
        })
        const second = yield* sessions.create({
          projectId: NO_PROJECT_ID,
          baseBranch: "main",
          worktreeBase: "main",
        })
        assert.strictEqual(second.autonomy, "accept_edits")
        assert.isFalse(second.inWorktree)
        assert.isTrue(existsSync(second.worktreePath))
        assert.notStrictEqual(first.worktreePath, second.worktreePath)

        const runs = yield* Ref.get((yield* FakeAgentLog).runs)
        assert.strictEqual(runs[0]?.cwd, first.worktreePath)
      }),
    ),
  )

  it.live("hides its built-in entry from the projects and keeps it as it is", () =>
    withDaemon(
      () => [],
      Effect.gen(function* () {
        const projects = yield* ProjectService
        assert.deepStrictEqual(yield* projects.list, [])
        const entry = yield* projects.get(NO_PROJECT_ID)
        const refused = [
          yield* Effect.flip(projects.remove(NO_PROJECT_ID)),
          yield* Effect.flip(projects.rename(NO_PROJECT_ID, "Mine")),
          yield* Effect.flip(projects.setDefaultAutonomy(NO_PROJECT_ID, "ask")),
          yield* Effect.flip(projects.setSettings(NO_PROJECT_ID, entry.settings)),
        ]
        assert.isTrue(refused.every((error) => error._tag === "ProjectNotFound"))
        assert.strictEqual((yield* projects.get(NO_PROJECT_ID)).name, "No project")
      }),
    ),
  )

  it.live("asks before it writes outside its folder, and lists and searches it without git", () =>
    withDaemon(
      () => [write("notes/today.md"), write(join("..", "elsewhere.md"))],
      Effect.gen(function* () {
        const files = yield* FilesService
        const sessions = yield* SessionService
        const approvals = yield* ApprovalService
        const session = yield* start()
        const outside = yield* eventually(
          "a request for the file outside the folder",
          Effect.map(contents(session.id), (snapshot) =>
            snapshot.approvals.find((approval) => approval._tag === "confirmation"),
          ),
        )
        yield* approvals.decideConfirmation(outside.confirmation.id, { decision: "deny" })
        yield* waitForStatus(session.id, "idle")
        const { toolCalls } = yield* contents(session.id)
        assert.deepStrictEqual(
          toolCalls.map((call) => call.status),
          ["succeeded", "denied"],
        )
        assert.isFalse(existsSync(join(dirname(session.worktreePath), "elsewhere.md")))
        assert.deepStrictEqual(yield* files.list(session.id), { files: ["notes/today.md"] })
        const found = yield* files.search(session.id, {
          query: "found",
          caseSensitive: false,
          wholeWord: false,
          regex: false,
        })
        assert.strictEqual(found.matches, 1)
        assert.lengthOf(yield* sessions.searchFiles(session.id, "today"), 1)
        assert.deepStrictEqual((yield* sessions.diff(session.id)).files, [])
      }),
    ),
  )

  it.live("never takes the repository around Humanity's folder for its own", () =>
    withDaemon(
      () => [write("a.txt")],
      Effect.gen(function* () {
        const sessions = yield* SessionService
        const session = yield* start()
        yield* waitForStatus(session.id, "idle")
        assert.strictEqual((yield* sessions.get(session.id)).branch, "")
        assert.deepStrictEqual((yield* sessions.diff(session.id)).files, [])
        const refused = [
          yield* Effect.flip(sessions.commits(session.id)),
          yield* Effect.flip(sessions.commit(session.id, "all of it")),
          yield* Effect.flip(sessions.setupWorktree(session.id)),
        ]
        assert.isTrue(refused.every((error) => error._tag === "GitNotARepository"))
      }),
      (home) => void git(home, "init", "--quiet"),
    ),
  )

  it.live("asks before a commit that would carry a secret, wherever the repository is", () =>
    Effect.gen(function* () {
      const elsewhere = yield* tempRepo()
      writeFileSync(join(elsewhere, "config.py"), SECRET)
      const clean = yield* tempRepo()
      yield* withDaemon(
        (prompt) => [run(prompt)],
        Effect.gen(function* () {
          const commits = (folder: string) => `cd "${folder}" && git add -A && git commit -m wip`
          const carries = yield* start(commits(elsewhere))
          const asked = yield* askedOrDone(carries.id)
          assert.deepStrictEqual(
            asked?.secrets?.map((secret) => secret.file),
            ["config.py"],
          )

          const fine = yield* start(commits(clean))
          assert.isNull(yield* askedOrDone(fine.id))

          const unknown = yield* start('cd "$TARGET" && git push')
          assert.strictEqual((yield* askedOrDone(unknown.id))?.secrets?.[0]?.kind, "Not scanned")
        }),
      )
    }),
  )

  it.live("forks into another folder of its own, with the files", () =>
    withDaemon(
      () => [write("report.md")],
      Effect.gen(function* () {
        const sessions = yield* SessionService
        const session = yield* start()
        yield* waitForStatus(session.id, "idle")
        const forked = yield* sessions.fork(session.id, undefined)
        assert.strictEqual(forked.projectId, NO_PROJECT_ID)
        assert.isFalse(forked.inWorktree)
        assert.notStrictEqual(forked.worktreePath, session.worktreePath)
        assert.strictEqual(readFileSync(join(forked.worktreePath, "report.md"), "utf8"), "found\n")
      }),
    ),
  )

  it.live("leaves its files when deleted, unless asked to delete them too", () =>
    withDaemon(
      (prompt) => (prompt === "write" ? [write("report.md")] : [{ text: "Nothing to save." }]),
      Effect.gen(function* () {
        const sessions = yield* SessionService
        const [kept, dropped, empty] = [
          yield* start("write"),
          yield* start("write"),
          yield* start("talk"),
        ]
        for (const { id } of [kept, dropped, empty]) yield* waitForStatus(id, "idle")
        yield* sessions.remove(kept.id, { removeWorktree: false })
        yield* sessions.remove(dropped.id, { removeWorktree: true })
        yield* sessions.remove(empty.id, { removeWorktree: false })
        assert.isTrue(existsSync(join(kept.worktreePath, "report.md")))
        assert.isFalse(existsSync(dropped.worktreePath))
        assert.isFalse(existsSync(empty.worktreePath))
      }),
    ),
  )
})

describe("the repositories a command can reach", () => {
  it("reads the folder the way the shell would", () => {
    assert.strictEqual(folderFromShell("/c/work/api", "C:\\x", "win32"), "c:/work/api")
    assert.strictEqual(folderFromShell("api", "C:\\x", "win32"), "C:\\x\\api")
    assert.strictEqual(folderFromShell("api", "/home/dev", "linux"), "/home/dev/api")
    assert.strictEqual(folderFromShell("/c/work/api", "/home/dev", "linux"), "/c/work/api")
    assert.strictEqual(
      folderFromShell("api", join(import.meta.dirname, "a")),
      join(import.meta.dirname, "a", "api"),
    )
  })

  it.effect("finds the ones cloned inside the thread's folder", () =>
    Effect.gen(function* () {
      const folder = yield* tempDir()
      const clone = join(folder, "work", "api")
      mkdirSync(clone, { recursive: true })
      git(clone, "init", "--quiet")
      const service = yield* GitService
      const { repositories, complete } = yield* repositoriesOf(service, folder, "git push")
      assert.isTrue(complete)
      assert.deepStrictEqual(
        repositories.map((path) => basename(path)),
        ["api"],
      )
    }).pipe(Effect.provide(gitLayer)),
  )
})
