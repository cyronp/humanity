import { assert, describe, it } from "@effect/vitest"
import type { SessionEvent } from "@humanity/contracts"
import { Effect, Fiber, Queue, Ref, Stream } from "effect"
import { FakeAgentLog, type FakeScript, type FakeStep } from "../src/agent/AgentRunnerFake.ts"
import { SessionService } from "../src/services/SessionService.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

const started = (task_id: string, description: string, fields: Record<string, unknown> = {}) =>
  ({
    raw: { type: "system", subtype: "task_started", task_id, description, ...fields },
  }) satisfies FakeStep

const ended = (task_id: string) =>
  ({
    raw: { type: "system", subtype: "task_notification", task_id, status: "completed" },
  }) satisfies FakeStep

const server = started("server", "Start the dev server", {
  task_type: "local_bash",
  is_backgrounded: true,
})

const subAgentTodo = [
  {
    raw: {
      type: "assistant",
      parent_tool_use_id: "toolu_parent",
      message: {
        content: [
          {
            type: "tool_use",
            id: "toolu_theirs",
            name: "TodoWrite",
            input: { todos: [{ content: "Theirs", status: "pending" }] },
          },
        ],
      },
    },
  },
  {
    raw: {
      type: "user",
      parent_tool_use_id: "toolu_parent",
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "toolu_theirs", content: "ok" }],
      },
    },
  },
] satisfies ReadonlyArray<FakeStep>

const script: FakeScript = (prompt) => {
  switch (prompt) {
    case "serve":
      return [server, started("look", "Look around", { task_type: "local_agent" }), { text: "Up." }]
    case "build":
      return [
        started("build", "npm run build", { task_type: "local_bash", is_backgrounded: true }),
        { text: "Building." },
        {
          afterwards: [
            ended("build"),
            { text: "Built." },
            { wait: true },
            { tool: "Write", input: { file_path: "built.txt", content: "ok\n" } },
            { text: "It built." },
          ],
        },
      ]
    case "hang":
      return [server, { hang: true }]
    case "plan":
      return [
        { tool: "TaskCreate", input: { subject: "Read" }, output: "Task #1 created: Read" },
        {
          tool: "TaskCreate",
          input: { subject: "Fix", activeForm: "Fixing" },
          output: "Task #2 created: Fix",
        },
        { tool: "TaskUpdate", input: { taskId: "1", status: "completed" } },
        ...subAgentTodo,
        { tool: "TaskUpdate", input: { taskId: "2", status: "in_progress" } },
        { text: "Planned." },
      ]
    default:
      return [{ text: "Done." }]
  }
}

const eventsUntil = (sessionId: string, done: (events: ReadonlyArray<SessionEvent>) => boolean) =>
  Effect.gen(function* () {
    const sessions = yield* SessionService
    const seen: Array<SessionEvent> = []
    yield* sessions.subscribe(sessionId).pipe(
      Stream.takeUntil((event) => {
        seen.push(event)
        return done(seen)
      }),
      Stream.runDrain,
    )
    return seen
  })

const statusesOf = (events: ReadonlyArray<SessionEvent>) =>
  events.flatMap((event) => (event._tag === "SessionStatusChanged" ? [event.status] : []))

describe("what an agent has running", () => {
  it.live("shows its background tasks after the turn, and stops one when asked", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "serve" })
        yield* waitForStatus(session.id, "idle")

        const { tasks } = yield* contents(session.id)
        assert.deepStrictEqual(
          tasks.map(({ id, kind, title, background }) => ({ id, kind, title, background })),
          [{ id: "server", kind: "command", title: "Start the dev server", background: true }],
        )

        yield* sessions.stopTask(session.id, "nothing-like-it")
        assert.deepStrictEqual(yield* Ref.get(log.stoppedTasks), [])
        yield* sessions.stopTask(session.id, "server")
        assert.deepStrictEqual(yield* Ref.get(log.stoppedTasks), ["server"])
        yield* eventually(
          "the task to go",
          Effect.map(contents(session.id), (snapshot) =>
            snapshot.tasks.length === 0 ? true : undefined,
          ),
        )
        assert.strictEqual((yield* sessions.get(session.id)).status, "idle")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("shows the thread as working when the agent goes on by itself", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id })
        const watching = yield* eventsUntil(
          session.id,
          (events) => statusesOf(events).filter((status) => status === "idle").length === 2,
        ).pipe(Effect.forkChild)
        yield* Effect.sleep("50 millis")
        yield* sessions.sendMessage(session.id, "build")
        const { wakeUps } = yield* FakeAgentLog
        yield* waitForStatus(session.id, "idle")
        yield* Queue.offer(wakeUps, undefined)
        yield* waitForStatus(session.id, "running")
        yield* Queue.offer(wakeUps, undefined)
        const events = yield* Fiber.join(watching)
        assert.deepStrictEqual(statusesOf(events), ["running", "idle", "running", "idle"])

        const { messages, turnChanges, tasks } = yield* contents(session.id)
        assert.deepStrictEqual(tasks, [])
        assert.deepStrictEqual(
          messages.flatMap(({ content }) => (content._tag === "notice" ? [content.text] : [])),
          ["“npm run build” ended, so the agent went on."],
        )
        const results = messages.filter(({ content }) => content._tag === "result")
        assert.strictEqual(results.length, 2)
        assert.deepStrictEqual(
          turnChanges.map(({ messageId, files }) => ({ messageId, files })),
          [{ messageId: results[1]?.id ?? "", files: 1 }],
        )
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("forgets its tasks when the agent is stopped for good", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hang" })
        yield* eventually(
          "the task",
          Effect.map(contents(session.id), (snapshot) =>
            snapshot.tasks.length === 1 ? true : undefined,
          ),
        )
        yield* sessions.end(session.id, { removeWorktree: false })
        assert.deepStrictEqual((yield* contents(session.id)).tasks, [])
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

describe("the agent's to-do list", () => {
  it.live("is kept without asking, and without a sub-agent's own list", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, autonomy: "ask" })
        const watching = yield* eventsUntil(session.id, (events) =>
          statusesOf(events).includes("idle"),
        ).pipe(Effect.forkChild)
        yield* Effect.sleep("50 millis")
        yield* sessions.sendMessage(session.id, "plan")
        const events = yield* Fiber.join(watching)

        const items = [
          { id: "1", text: "Read", status: "completed" },
          { id: "2", text: "Fix", doing: "Fixing", status: "in_progress" },
        ]
        assert.deepStrictEqual((yield* contents(session.id)).todos?.items, items as never)
        const updates = events.flatMap((event) =>
          event._tag === "TodosChanged" ? [event.todos?.items.length] : [],
        )
        assert.deepStrictEqual(updates, [1, 2, 2, 2])
        assert.deepStrictEqual(yield* Ref.get(log.permissions), [])

        const { toolCalls } = yield* contents(session.id)
        assert.strictEqual(
          toolCalls.find((call) => call.toolUseId === "toolu_theirs")?.parentToolUseId,
          "toolu_parent",
        )
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})
