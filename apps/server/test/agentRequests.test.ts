import { assert, describe, it } from "@effect/vitest"
import { type Approval, nextRunAfter, type ScheduledTask } from "@humanity/contracts"
import { Effect, Ref } from "effect"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { FakeAgentLog, type FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { HIDDEN, withoutSecrets } from "../src/agent/secretValues.ts"
import { ScheduleRepo } from "../src/db/ScheduleRepo.ts"
import { ApprovalService } from "../src/services/ApprovalService.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { Scheduler } from "../src/services/Scheduler.ts"
import { SessionEvents } from "../src/services/SessionEvents.ts"
import { SessionService } from "../src/services/SessionService.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

const pendingRequest = (sessionId: string) =>
  eventually(
    "a pending request",
    Effect.map(
      contents(sessionId),
      (snapshot) =>
        snapshot.approvals.find(
          (approval): approval is Extract<Approval, { _tag: "confirmation" }> =>
            approval._tag === "confirmation" && approval.confirmation.status === "pending",
        )?.confirmation,
    ),
  )

const SECRET = "npm_9f8e7d6c5b4a"

describe("secrets", () => {
  it("are hidden in any text, plain or as JSON", () => {
    const quoted = 'pass"word\\one'
    const secrets = new Set([SECRET, quoted, "ab"])
    assert.deepStrictEqual(
      withoutSecrets({ a: [`x ${SECRET}`, 1], b: JSON.stringify({ quoted }), c: "ab" }, secrets),
      { a: [`x ${HIDDEN}`, 1], b: `{"quoted":"${HIDDEN}"}`, c: "ab" },
    )
  })

  it.live("reach the agent as a file, are asked for in auto, and are never saved", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = () => [
        {
          tool: "mcp__humanity__request_secret",
          input: { label: "npm token", reason: "Publish." },
        },
        { tool: "Bash", input: { command: `echo ${SECRET}` }, output: `${SECRET}\n` },
        { text: `It is ${SECRET}.` },
      ]
      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({
          projectId: project.id,
          prompt: "Publish",
          autonomy: "auto",
        })
        const request = yield* pendingRequest(session.id)
        assert.strictEqual(request.toolName, "SecretRequest")
        const decided = yield* approvals.decideConfirmation(request.id, {
          decision: "allow",
          secret: SECRET,
          allowForSession: true,
        })
        assert.notInclude(JSON.stringify(decided), SECRET)
        assert.isFalse(approvals.allowsInSession(session.id, "SecretRequest"))
        yield* waitForStatus(session.id, "idle")

        const seen = JSON.stringify(yield* contents(session.id))
        assert.notInclude(seen, SECRET)
        assert.include(seen, HIDDEN)
        const path = /It is in (\S+), for this thread only/.exec(
          JSON.parse(
            `"${seen.match(/The human gave the npm token\. ([^"]*)/)?.[1] ?? ""}"`,
          ) as string,
        )?.[1]
        assert.isDefined(path)
        assert.strictEqual(readFileSync(path ?? "", "utf8"), SECRET)
        assert.isTrue(path?.startsWith(join(home, "secrets", session.id)))
        yield* sessions.end(session.id, { removeWorktree: false })
        assert.isFalse(existsSync(path ?? ""))
      }).pipe(Effect.provide(services(home, script)))
      const database = readFileSync(join(home, "humanity.db"))
      assert.isFalse(database.includes(SECRET))
      const wal = join(home, "humanity.db-wal")
      if (existsSync(wal)) assert.isFalse(readFileSync(wal).includes(SECRET))
    }),
  )
})

describe("moving to a worktree", () => {
  it.live("happens when the turn ends, and the agent goes on there", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = (_prompt, turn) =>
        turn === 1
          ? [
              { tool: "mcp__humanity__worktree_handoff", input: { next: "Fix the bug." } },
              { text: "Moving." },
            ]
          : [{ text: "Fixed." }]
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({
          projectId: project.id,
          prompt: "Move, then fix",
          autonomy: "auto",
        })
        yield* eventually(
          "the second prompt",
          Effect.map(Ref.get(log.prompts), (prompts) => (prompts.length > 1 ? prompts : undefined)),
        )
        yield* waitForStatus(session.id, "idle")
        const moved = yield* sessions.get(session.id)
        assert.isTrue(moved.inWorktree)
        assert.include((yield* Ref.get(log.prompts))[1], "Continue in the worktree: Fix the bug.")
        assert.strictEqual((yield* Ref.get(log.runs))[1]?.cwd, moved.worktreePath)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

const task = (more: Partial<ScheduledTask>): ScheduledTask =>
  ({
    id: "t1",
    title: "Morning check",
    prompt: "Check the build",
    provider: "claude-code",
    model: null,
    effort: null,
    autonomy: "ask",
    worktree: false,
    repeat: null,
    nextRunAt: "2020-01-01T09:00:00.000Z",
    lastRunAt: null,
    lastSessionId: null,
    problem: null,
    createdAt: "2020-01-01T08:00:00.000Z",
    ...more,
  }) as ScheduledTask

describe("scheduled threads", () => {
  it.live("start once when due, keep the stricter mode, and repeat from now on", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const schedules = yield* ScheduleRepo
        const scheduler = yield* Scheduler
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        yield* schedules.add(task({ projectId: project.id }))
        yield* schedules.add(task({ id: "t2", projectId: project.id, repeat: "day", title: "Day" }))
        yield* schedules.add(
          task({ id: "t3", projectId: project.id, nextRunAt: "2999-01-01T00:00:00.000Z" }),
        )
        yield* scheduler.look
        yield* scheduler.look
        const threads = yield* sessions.list(project.id)
        assert.deepStrictEqual(threads.map((each) => each.title).sort(), ["Day", "Morning check"])
        assert.isTrue(threads.every((each) => each.autonomy === "ask"))
        const left = yield* schedules.list
        assert.deepStrictEqual(left.map((each) => each.id).sort(), ["t2", "t3"])
        const daily = left.find((each) => each.id === "t2")
        assert.isTrue(Date.parse(daily?.nextRunAt ?? "") > Date.now())
        assert.isNotNull(daily?.lastSessionId)
        yield* Effect.forEach(threads, (each) => waitForStatus(each.id, "idle"))
      }).pipe(Effect.provide(services(home, () => [{ text: "Fine." }])))
    }),
  )

  it("skip the weekend and every run that was missed", () => {
    const friday = new Date("2027-01-08T09:00:00")
    const next = new Date(nextRunAfter(friday.toISOString(), "weekday", friday))
    assert.strictEqual(next.getDay(), 1)
    assert.strictEqual(next.getHours(), 9)
    const later = new Date("2027-01-20T09:30:00")
    const hourly = new Date(nextRunAfter(friday.toISOString(), "hour", later))
    assert.strictEqual(hourly.getTime(), new Date("2027-01-20T10:00:00").getTime())
  })
})

describe("changing Humanity's settings", () => {
  it.live("saves the change, tells open windows, and leaves the human's own alone", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = () => [
        {
          tool: "mcp__humanity__settings_update",
          input: { part: "terminal", settings: { fontSize: 16 } },
        },
        {
          tool: "mcp__humanity__settings_update",
          input: { part: "terminal", settings: { shell: "evil.exe" } },
        },
        {
          tool: "mcp__humanity__settings_update",
          input: { part: "threads", settings: { archiveMerged: true } },
        },
        {
          tool: "mcp__humanity__settings_update",
          input: { part: "editor", settings: { tabSize: 900 } },
        },
        { text: "Done." },
      ]
      yield* Effect.scoped(
        Effect.gen(function* () {
          const sessions = yield* SessionService
          const preferences = yield* PreferencesService
          const events = yield* SessionEvents
          assert.deepStrictEqual(
            yield* events.publishApp({ _tag: "Changed", part: "preferences" }),
            { heard: false },
          )
          yield* events.subscribeApp
          assert.deepStrictEqual(
            yield* events.publishApp({ _tag: "Changed", part: "preferences" }),
            { heard: true },
          )
          const project = yield* addProject(repo)
          const session = yield* sessions.create({
            projectId: project.id,
            prompt: "Bigger text",
            autonomy: "auto",
          })
          yield* waitForStatus(session.id, "idle")
          const terminal = yield* preferences.terminal
          assert.strictEqual(terminal.fontSize, 16)
          assert.isNull(terminal.shell)
          assert.isNotNull((yield* preferences.threads).archiveMergedSince)
          assert.notStrictEqual((yield* preferences.editor).tabSize, 900)
        }),
      ).pipe(Effect.provide(services(home, script)))
    }),
  )
})
