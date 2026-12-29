import { assert, describe, it, vi } from "@effect/vitest"
import { DEFAULT_PROJECT_SETTINGS, REPLAY_PAGE } from "@humanity/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { ReplayService } from "../src/services/ReplayService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { makeFakePtyHost } from "../src/terminal/PtyHost.ts"
import { git } from "./helpers.ts"
import { addProject, eventually, services, setup, waitForStatus } from "./sessionHelpers.ts"

// Real Git work: slow on Windows.
vi.setConfig({ testTimeout: 60_000 })

const osc = (payload: string) => `\x1b]${payload}\x07`

const CHECK = [
  "import { readFileSync } from 'node:fs'",
  "if (readFileSync('a.txt', 'utf8').includes('broken')) { console.error('a.txt is broken'); process.exit(1) }",
].join("\n")

const shellIn = (repo: string) =>
  makeFakePtyHost({
    onSpawn: (pty) => void setTimeout(() => pty.print(`${osc("133;A")}$ `), 0),
    onWrite: (pty, data) => {
      if (!data.endsWith("\r")) return
      const broken = readFileSync(join(repo, "a.txt"), "utf8").includes("broken")
      pty.print(
        `${data.slice(0, -1)}\r\n${osc("133;C")}${broken ? "a.txt is broken" : "fine"}\r\n${osc(`133;D;${broken ? 1 : 0}`)}${osc("133;A")}$ `,
      )
    },
  }).layer

const writes: FakeScript = (prompt) => [
  { tool: "Write", input: { file_path: "a.txt", content: `${prompt}\n` } },
  { text: "Done." },
]

const layer = (home: string, repo: string) =>
  services(home, writes, undefined, undefined, undefined, undefined, shellIn(repo))

const prepare = (repo: string, command = "node check.mjs") =>
  Effect.gen(function* () {
    const sessions = yield* SessionService
    const projects = yield* ProjectService
    const project = yield* addProject(repo)
    yield* projects.setSettings(project.id, {
      ...DEFAULT_PROJECT_SETTINGS,
      checks: [{ name: "unit", command, autoRun: false }],
    })
    const thread = yield* sessions.create({ projectId: project.id, prompt: "good 1" })
    yield* waitForStatus(thread.id, "idle")
    const say = (text: string) =>
      Effect.gen(function* () {
        yield* sessions.sendMessage(thread.id, text)
        yield* eventually(
          `the turn of ${text}`,
          Effect.map(sessions.get(thread.id), (session) =>
            session.status === "idle" && readFileSync(join(repo, "a.txt"), "utf8") === `${text}\n`
              ? true
              : undefined,
          ),
        )
      })
    return { project, thread, say }
  })

const settled = (sessionId: string) =>
  ReplayService.use((replay) =>
    eventually(
      "the search to end",
      Effect.gen(function* () {
        yield* Effect.sleep("50 millis")
        const found = (yield* replay.breaks(sessionId))[0]?.investigation
        return found == null || found.state === "running" ? undefined : found
      }),
    ),
  )

describe("replaying a thread", () => {
  it.live("finds the turn that broke a check, in worktrees of its own", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "original\n", "check.mjs": CHECK })
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const replay = yield* ReplayService
        const { project, thread, say } = yield* prepare(repo)
        yield* sessions.runChecks(thread.id)
        yield* say("good 2")
        yield* say("broken 3")
        yield* say("broken 4")
        yield* sessions.runChecks(thread.id)

        const revisions = yield* replay.revisions(thread.id)
        const after = revisions.filter((each) => each.kind === "after_turn")
        assert.lengthOf(after, 4)
        assert.isTrue(revisions.every((each) => each.available))
        assert.deepStrictEqual(
          after.map((each) => each.checks.map((check) => check.outcome)),
          [["passed"], [], [], ["failed"]],
        )
        assert.isTrue(after[3]!.latest)

        const [report] = yield* replay.breaks(thread.id)
        assert.strictEqual(report?.interval._tag, "Interval")
        assert.isTrue(report?.approved)
        assert.isNull(report?.investigation)

        const before = {
          status: git(repo, "status", "--porcelain"),
          head: git(repo, "rev-parse", "HEAD"),
        }
        const started = yield* replay.investigate(thread.id, "unit")
        assert.strictEqual(started.state, "running")
        const twice = yield* Effect.flip(replay.investigate(thread.id, "unit"))
        assert.strictEqual(twice._tag, "ReplayUnavailable")
        const found = yield* settled(thread.id)
        assert.strictEqual(found.state, "completed", found.note ?? "")
        assert.strictEqual(found.lastPass, after[1]!.id)
        assert.strictEqual(found.firstFail, after[2]!.id)
        assert.isTrue(found.conclusive)

        // The thread's own files and history stay as they were.
        assert.deepStrictEqual(before, {
          status: git(repo, "status", "--porcelain"),
          head: git(repo, "rev-parse", "HEAD"),
        })
        assert.strictEqual(readFileSync(join(repo, "a.txt"), "utf8"), "broken 4\n")
        assert.deepStrictEqual(readdirSync(join(home, "worktrees", project.id, "replay")), [])
        assert.notInclude(git(repo, "worktree", "list"), "replay")

        const compared = yield* replay.compare(thread.id, after[1]!.id, after[2]!.id)
        assert.deepStrictEqual(
          compared.files.map((file) => file.filePath),
          ["a.txt"],
        )
        const fork = after[1]!.forkMessageId
        const forked = yield* sessions.fork(thread.id, fork ?? "")
        assert.strictEqual(readFileSync(join(forked.worktreePath, "a.txt"), "utf8"), "good 2\n")
        assert.strictEqual(readFileSync(join(repo, "a.txt"), "utf8"), "broken 4\n")
      }).pipe(Effect.provide(layer(home, repo)))
    }),
  )

  it.live("cancels a search, and calls one cut by a restart interrupted", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({
        "a.txt": "original\n",
        "check.mjs": `await new Promise((done) => setTimeout(done, 30000))\n`,
      })
      const id = yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const replay = yield* ReplayService
        const sql = yield* SqlClient.SqlClient
        const { project, thread, say } = yield* prepare(repo)
        yield* sessions.runChecks(thread.id)
        yield* say("broken 2")
        yield* sessions.runChecks(thread.id)
        const started = yield* replay.investigate(thread.id, "unit")
        yield* eventually(
          "its worktree",
          Effect.sync(() =>
            existsSync(join(home, "worktrees", project.id, "replay")) ? true : undefined,
          ),
        )
        const cancelled = yield* replay.cancel(started.id)
        assert.strictEqual(cancelled.state, "cancelled")
        assert.deepStrictEqual(readdirSync(join(home, "worktrees", project.id, "replay")), [])
        yield* sql`UPDATE investigations SET state = 'running' WHERE id = ${started.id}`
        return thread.id
      }).pipe(Effect.provide(layer(home, repo)))
      yield* Effect.gen(function* () {
        const replay = yield* ReplayService
        const [report] = yield* replay.breaks(id)
        assert.strictEqual(report?.investigation?.state, "interrupted")
      }).pipe(Effect.provide(layer(home, repo)))
    }),
  )

  it.live("pages through the timeline and says when a snapshot is gone", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "original\n", "check.mjs": CHECK })
      yield* Effect.gen(function* () {
        const replay = yield* ReplayService
        const { thread, say } = yield* prepare(repo)
        yield* say("good 2")
        const page = yield* replay.timeline(thread.id, {})
        assert.isNull(page.before)
        assert.strictEqual(page.total, page.entries.length)
        assert.isBelow(page.total, REPLAY_PAGE)
        assert.deepStrictEqual(
          page.entries.map((entry) => entry.kind),
          ["prompt", "edit", "turn", "prompt", "edit", "turn"],
        )
        assert.isTrue(
          page.entries
            .filter((entry) => entry.kind === "turn")
            .every((entry) => entry.revisionId !== null),
        )
        const older = yield* replay.timeline(thread.id, { before: page.entries[3]!.id })
        assert.lengthOf(older.entries, 3)
        const prompts = yield* replay.timeline(thread.id, { kinds: ["prompt"] })
        assert.strictEqual(prompts.total, 2)

        rmSync(join(home, "checkpoints", thread.id), { recursive: true, force: true })
        const revisions = yield* replay.revisions(thread.id)
        assert.isTrue(revisions.every((each) => !each.available && each.unavailableReason !== null))
        const compared = yield* replay.compare(thread.id, revisions[0]!.id, revisions[1]!.id)
        assert.isNotNull(compared.gap)
        assert.strictEqual((yield* replay.timeline(thread.id, {})).restorable, 0)
      }).pipe(Effect.provide(layer(home, repo)))
    }),
  )
})
