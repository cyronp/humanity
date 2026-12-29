import { assert, describe, it, vi } from "@effect/vitest"
import { DEFAULT_PROJECT_SETTINGS, type CompareRun } from "@humanity/contracts"
import { Effect, Ref } from "effect"
import { SqlClient } from "effect/sql"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { FakeAgentLog, type FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { UsageRepo } from "../src/db/UsageRepo.ts"
import { Kiro } from "../src/kiro/Kiro.ts"
import { ArenaReviewService, reviewPrompt } from "../src/services/ArenaReviewService.ts"
import { BriefingService } from "../src/services/BriefingService.ts"
import { LibraryService } from "../src/services/LibraryService.ts"
import { LimitHandoffService } from "../src/services/LimitHandoffService.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { ThreadTelemetry } from "../src/services/ThreadTelemetry.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

// Real Git work: slow on Windows.
vi.setConfig({ testTimeout: 60_000 })

const kiro = Kiro.layerTest({
  probe: () =>
    Effect.succeed({ cliVersion: "3.0.0", kiroHome: "/home/me/.kiro", signedIn: true, models: [] }),
})

const failsWith =
  (text: string): FakeScript =>
  () => [
    {
      raw: {
        type: "result",
        subtype: "success",
        is_error: true,
        result: text,
        duration_ms: 1,
        num_turns: 1,
        total_cost_usd: 0,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    { hang: true },
  ]

const layer = (home: string, script: FakeScript = () => [{ text: "All done." }]) =>
  services(home, script, undefined, undefined, undefined, kiro)

describe("the briefing", () => {
  it.live("puts away what was read and keeps what still waits, across a restart", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const asks: FakeScript = (prompt) =>
        prompt === "Ask"
          ? [{ tool: "Bash", input: { command: "npm install" } }, { text: "Installed." }]
          : [{ text: "All done." }]
      const ids = yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const briefing = yield* BriefingService
        const project = yield* addProject(repo)
        const done = yield* sessions.create({ projectId: project.id, prompt: "Finish" })
        const waiting = yield* sessions.create({
          projectId: project.id,
          prompt: "Ask",
          autonomy: "ask",
        })
        yield* waitForStatus(done.id, "idle")
        yield* waitForStatus(waiting.id, "waiting_for_human")
        const { entries } = yield* briefing.get
        assert.deepStrictEqual(
          entries.map((entry) => [entry.kind, entry.sessionId]),
          [
            ["waiting", waiting.id],
            ["completed", done.id],
          ],
        )
        assert.strictEqual(entries[1]?.text, "All done.")
        const after = yield* briefing.acknowledge(entries[1]!.at)
        assert.deepStrictEqual(
          after.entries.map((entry) => entry.kind),
          ["waiting"],
        )
        return { done: done.id, waiting: waiting.id }
      }).pipe(Effect.provide(layer(home, asks)))
      yield* Effect.gen(function* () {
        const briefing = yield* BriefingService
        const { entries, acknowledgedAt } = yield* briefing.get
        assert.isNotNull(acknowledgedAt)
        assert.isFalse(entries.some((entry) => entry.sessionId === ids.done))
        const future = yield* briefing.acknowledge("2999-01-01T00:00:00.000Z")
        assert.isBelow(Date.parse(future.acknowledgedAt ?? ""), Date.now() + 1_000)
      }).pipe(Effect.provide(layer(home, asks)))
    }),
  )
})

describe("bookmarks and templates", () => {
  it.live("says when a bookmarked message is gone, and survives a restart", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const id = yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const library = yield* LibraryService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({ projectId: project.id, prompt: "Finish" })
        yield* waitForStatus(thread.id, "idle")
        const message = (yield* contents(thread.id)).messages[0]!
        const mark = {
          sessionId: thread.id,
          kind: "message" as const,
          targetId: message.id,
          messageId: message.id,
          title: "The start",
          note: "",
        }
        const saved = yield* library.saveBookmark(mark)
        const again = yield* library.saveBookmark({ ...mark, note: "Look here" })
        assert.strictEqual(again.id, saved.id)
        yield* library.saveTemplate({
          projectId: project.id,
          name: "Review",
          text: "Review {{file}}",
          files: ["README.md"],
          model: null,
        })
        return thread.id
      }).pipe(Effect.provide(layer(home)))
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const library = yield* LibraryService
        const [bookmark] = yield* library.bookmarks
        assert.strictEqual(bookmark?.note, "Look here")
        assert.isTrue(bookmark?.available)
        yield* sessions.remove(id, { removeWorktree: false })
        assert.isFalse((yield* library.bookmarks)[0]?.available)
        const template = (yield* library.templates)[0]
        assert.strictEqual(template?.text, "Review {{file}}")
        yield* projects.remove(template?.projectId ?? "")
        assert.lengthOf(yield* library.templates, 0)
        assert.lengthOf(yield* library.bookmarks, 0)
      }).pipe(Effect.provide(layer(home)))
    }),
  )
})

describe("the activity map", () => {
  it.live("shows an overlap of two worktrees and leaves reads out", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = (prompt) =>
        prompt === "Read"
          ? [{ tool: "Read", input: { file_path: "README.md" } }, { text: "Read it." }]
          : [{ tool: "Write", input: { file_path: "a.txt", content: prompt } }, { text: "Done." }]
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const telemetry = yield* ThreadTelemetry
        const project = yield* addProject(repo)
        const start = (prompt: string) =>
          sessions
            .create({ projectId: project.id, prompt, worktreeBase: "main" })
            .pipe(Effect.tap((thread) => waitForStatus(thread.id, "idle")))
        const one = yield* start("one")
        const two = yield* start("two")
        const reader = yield* start("Read")
        const map = yield* telemetry.activityMap(project.id)
        assert.deepStrictEqual(
          map.files.map((file) => [file.path, file.overlap]),
          [["a.txt", true]],
        )
        assert.sameMembers([...map.files[0]!.edited], [one.id, two.id])
        assert.isFalse(map.threads.some((thread) => thread.sessionId === reader.id))
      }).pipe(Effect.provide(layer(home, script)))
    }),
  )

  it.live("does not say who changed a file both threads of one folder changed", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const telemetry = yield* ThreadTelemetry
        const project = yield* addProject(repo)
        const one = yield* sessions.create({ projectId: project.id, prompt: "one" })
        yield* waitForStatus(one.id, "idle")
        const two = yield* sessions.create({ projectId: project.id, prompt: "two" })
        yield* waitForStatus(two.id, "idle")
        writeFileSync(join(repo, "outside.txt"), "by the human")
        const map = yield* telemetry.activityMap(project.id)
        const file = map.files.find((each) => each.path === "outside.txt")
        assert.deepStrictEqual(file?.edited, [])
        assert.lengthOf(file?.shared ?? [], 2)
      }).pipe(Effect.provide(layer(home)))
    }),
  )
})

describe("usage samples", () => {
  it.live("are read back per account and window", () =>
    Effect.gen(function* () {
      const { home } = yield* setup()
      yield* Effect.gen(function* () {
        const usage = yield* UsageRepo
        const window = { utilization: 40, resetsAt: null }
        yield* usage.recordPlan(
          "codex",
          "work",
          { fiveHour: window, sevenDay: null, models: [] },
          "2026-01-02T00:00:00.000Z",
        )
        yield* usage.recordPlan(
          "codex",
          null,
          { fiveHour: null, sevenDay: window, models: [] },
          "2026-01-01T00:00:00.000Z",
        )
        assert.lengthOf(yield* usage.planSamples("2026-01-01T12:00:00.000Z"), 1)
        assert.deepStrictEqual(
          (yield* usage.planSamples("2025-01-01T00:00:00.000Z")).map((sample) => [
            sample.accountKey,
            sample.window,
          ]),
          [
            ["", "seven_day"],
            ["work", "five_hour"],
          ],
        )
      }).pipe(Effect.provide(layer(home)))
    }),
  )
})

describe("moving on when the plan runs out", () => {
  it.live("sends the reviewed context once and drops the retry at the reset", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const handoff = yield* LimitHandoffService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({
          projectId: project.id,
          prompt: "Fix the login",
          autonomy: "ask",
        })
        yield* waitForStatus(thread.id, "error")
        yield* sessions.sendMessage(thread.id, "Fix the login", [], [], {
          sendAt: new Date(Date.now() + 3_600_000).toISOString(),
        })
        const before = yield* sessions.get(thread.id)

        const prepared = yield* handoff.prepare({ sessionId: thread.id })
        assert.strictEqual(prepared.destination?.provider, "kiro")
        assert.include(prepared.preview?.text ?? "", "Fix the login")
        assert.lengthOf(prepared.retries, 1)
        // Looking at it moves nothing.
        assert.deepStrictEqual(yield* sessions.get(thread.id), before)
        assert.lengthOf((yield* contents(thread.id)).queued, 1)

        const confirm = handoff.confirm({
          sessionId: thread.id,
          provider: "kiro",
          model: null,
          accountId: prepared.destination?.accountId ?? "",
          message: "Go on with the login",
          excluded: [],
          retries: prepared.retries,
        })
        const moved = yield* confirm
        assert.strictEqual(moved.provider, "kiro")
        assert.strictEqual(moved.autonomy, "ask")
        assert.lengthOf((yield* contents(thread.id)).queued, 0)
        const again = yield* Effect.flip(confirm)
        assert.strictEqual(again._tag, "HandoffUnavailable")
        const sent = yield* eventually(
          "the message to the new agent",
          Effect.map(Ref.get(log.sent), (all) =>
            all.some((each) => each.text.includes("Go on with the login")) ? all : undefined,
          ),
        )
        const carried = sent.filter((each) => each.text.includes("Go on with the login"))
        assert.lengthOf(carried, 1)
        assert.include(carried[0]?.text ?? "", "<humanity-handoff>")
      }).pipe(Effect.provide(layer(home, failsWith("You've hit your usage limit"))))
    }),
  )

  it.live("offers nothing after a network failure", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const handoff = yield* LimitHandoffService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({ projectId: project.id, prompt: "Hi" })
        yield* waitForStatus(thread.id, "error")
        const refused = yield* Effect.flip(handoff.prepare({ sessionId: thread.id }))
        assert.strictEqual(refused._tag, "HandoffUnavailable")
      }).pipe(Effect.provide(layer(home, failsWith("fetch failed: ECONNRESET"))))
    }),
  )
})

const run = (paths: ReadonlyArray<string>, line = "+one") =>
  ({
    session: { id: "s" },
    diff: {
      files: paths.map((filePath) => ({
        filePath,
        kind: "modify",
        binary: false,
        hunks: [{ index: 0, oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, lines: [line] }],
      })),
    },
    evaluation: null,
  }) as unknown as CompareRun

describe("Arena reviews", () => {
  it("leaves sensitive and long files out, and says so", () => {
    const { prompt, included, omitted } = reviewPrompt(
      [run(["a.ts", ".env"]), run(["b.ts"], `+${"x".repeat(5_000)}`)],
      (path) => path === ".env",
      2_000,
    )
    assert.deepStrictEqual(included, ["Run 1: a.ts"])
    assert.deepStrictEqual(omitted, ["Run 1: .env (sensitive)", "Run 2: b.ts (too long)"])
    assert.include(prompt, "Run 1: .env (sensitive)")
    assert.notInclude(prompt, "xxxx")
  })

  it.live("asks a thread that can change nothing, and marks the opinion outdated", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = (prompt) =>
        prompt.includes("Review these")
          ? [{ text: "Run 1 is better." }]
          : [{ tool: "Write", input: { file_path: "a.txt", content: "x\n" } }, { text: "Done." }]
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const reviews = yield* ArenaReviewService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, DEFAULT_PROJECT_SETTINGS)
        const runs = yield* sessions.createGroup({
          projectId: project.id,
          prompt: "Write a.txt",
          runs: [
            { provider: "claude-code", model: "opus" },
            { provider: "claude-code", model: "sonnet" },
          ],
        })
        const groupId = runs[0]!.groupId!
        yield* Effect.flip(reviews.preview({ groupId, provider: "antigravity", model: null }))
        for (const each of runs) yield* waitForStatus(each.id, "idle")
        const refused = yield* Effect.flip(
          reviews.preview({ groupId, provider: "claude-code", model: null }),
        )
        assert.include(refused.message, "signed in")
        const preview = yield* reviews.preview({ groupId, provider: "kiro", model: null })
        assert.lengthOf(preview.included, 2)
        assert.lengthOf(yield* reviews.list(groupId), 0)
        const asked = yield* reviews.request({
          groupId,
          provider: "kiro",
          model: null,
          prompt: preview.prompt,
        })
        const reviewer = yield* sessions.get(asked.sessionId ?? "")
        assert.strictEqual(reviewer.autonomy, "plan")
        assert.isNull(reviewer.groupId)
        assert.isFalse(asked.outdated)
        assert.lengthOf((yield* sessions.compareGroup(groupId)).runs, 2)
        writeFileSync(join(runs[0]!.worktreePath, "a.txt"), "changed\n")
        assert.isTrue((yield* reviews.list(groupId))[0]?.outdated)
        const sql = yield* SqlClient.SqlClient
        assert.lengthOf(yield* sql`SELECT * FROM arena_reviews`, 1)
      }).pipe(Effect.provide(layer(home, script)))
    }),
  )
})
