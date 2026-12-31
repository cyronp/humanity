import {
  type Approval,
  type ChatMessage,
  ConfirmationId,
  type MessageContent,
  type RunningTask,
  type Session,
  SessionId,
  type SessionStatus,
  type TodoList,
  type ToolCall,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { planLine, planOfSteps, withOnePlanStep } from "@/features/chat/plan"
import type { Step } from "@/features/chat/turns"
import {
  activityOfThread,
  besideTurn,
  runningItems,
  turnStartOf,
} from "@/features/session/activity"

const sessionId = SessionId.make("s1")
const time = (seconds: number) => new Date(Date.UTC(2026, 11, 26, 10, 0, seconds)).toISOString()

const message = (seconds: number, content: MessageContent): ChatMessage => ({
  id: `m${seconds}`,
  sessionId,
  content,
  createdAt: time(seconds),
})
const user = (seconds: number) => message(seconds, { _tag: "user", text: "Go" })
const result = (seconds: number) =>
  message(seconds, {
    _tag: "result",
    subtype: "success",
    isError: false,
    text: null,
    durationMs: 1,
    numTurns: 1,
    costUsd: 0,
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
  })

const call = (
  toolUseId: string,
  toolName: string,
  input: unknown,
  extra: Partial<ToolCall> = {},
): ToolCall => ({
  id: toolUseId,
  sessionId,
  toolUseId,
  toolName,
  input,
  output: null,
  status: "running",
  startedAt: time(0),
  finishedAt: null,
  ...extra,
})

const task = (id: string, extra: Partial<RunningTask> = {}): RunningTask => ({
  id,
  toolUseId: null,
  kind: "command",
  title: id,
  agentType: null,
  background: true,
  activity: null,
  startedAt: time(5),
  ...extra,
})

const todos = (seconds: number): TodoList => ({
  items: [
    { id: "1", text: "Read", status: "completed" },
    { id: "2", text: "Test", doing: "Running the tests", status: "in_progress" },
  ],
  updatedAt: time(seconds),
})

const view = (options: {
  readonly status?: SessionStatus
  readonly messages?: ReadonlyArray<ChatMessage>
  readonly todos?: TodoList
  readonly tasks?: ReadonlyArray<RunningTask>
  readonly calls?: ReadonlyArray<ToolCall>
  readonly approvals?: ReadonlyArray<Approval>
}) => ({
  session: { id: sessionId, status: options.status ?? "running" } as Session,
  messages: options.messages ?? [user(1)],
  todos: options.todos ?? null,
  tasks: options.tasks ?? [],
  toolCalls: Object.fromEntries((options.calls ?? []).map((each) => [each.toolUseId, each])),
  approvals: options.approvals ?? [],
})

describe("the plan above the composer", () => {
  it("shows only while the agent works, and only a plan of this turn", () => {
    expect(activityOfThread(view({ todos: todos(2) })).plan).toBeDefined()
    expect(activityOfThread(view({ todos: todos(2), status: "idle" })).plan).toBeUndefined()
    expect(
      activityOfThread(view({ todos: todos(2), messages: [user(1), result(3), user(4)] })).plan,
    ).toBeUndefined()
  })

  it("starts a turn at its first message, not at one steered into it", () => {
    expect(turnStartOf([user(1), result(3), user(4), user(6)])).toBe(time(4))
    expect(turnStartOf([user(1), result(3)])).toBe(time(3))
    expect(turnStartOf([])).toBeUndefined()
  })
})

describe("what is running", () => {
  const now = Date.parse(time(60))

  it("leaves one command of the turn to the transcript", () => {
    const one = activityOfThread(view({ calls: [call("a", "Bash", { command: "npm test" })] }))
    expect(runningItems(one, now)).toEqual([])
  })

  it("lists several at once, and anything in the background, oldest first", () => {
    const several = activityOfThread(
      view({
        tasks: [task("server"), task("agent", { toolUseId: "b", kind: "agent" })],
        calls: [
          call("a", "Bash", { command: "npm test", description: "Run the tests" }),
          call("b", "Agent", { description: "Known as a task" }),
          call("c", "Read", { file_path: "a.ts" }),
          call("d", "Bash", { command: "ls" }, { status: "succeeded" }),
          call("e", "Bash", { command: "ls" }, { parentToolUseId: "b" }),
        ],
      }),
    )
    expect(runningItems(several, now).map(({ title, taskId }) => [title, taskId])).toEqual([
      ["Run the tests", undefined],
      ["server", "server"],
      ["agent", "agent"],
    ])
    expect(besideTurn(runningItems(several, now)).map(({ title }) => title)).toEqual(["server"])
    const idle = activityOfThread(view({ status: "idle", tasks: [task("server")] }))
    expect(runningItems(idle, now)).toHaveLength(1)
  })

  it("does not flash a command that has just started, or count one that waits for the human", () => {
    const calls = [
      call("a", "Bash", { command: "one" }),
      call("b", "Bash", { command: "two" }, { startedAt: time(59) }),
      call("c", "Bash", { command: "three" }),
    ]
    const approvals: ReadonlyArray<Approval> = [
      {
        _tag: "confirmation",
        confirmation: {
          id: ConfirmationId.make("c1"),
          sessionId,
          toolUseId: "c",
          toolName: "Bash",
          input: {},
          status: "pending",
          createdAt: time(1),
        },
      },
    ]
    const doing = activityOfThread(view({ calls, approvals }))
    expect(runningItems(doing, now)).toEqual([])
    expect(runningItems(doing, now + 5000)).toHaveLength(2)
  })
})

describe("the plan in a turn", () => {
  const step = (toolUseId: string, toolName: string): Step => ({
    _tag: "tool",
    toolUseId,
    toolName,
    input: {},
  })
  const done = (toolUseId: string, toolName: string, input: unknown, structured?: unknown) =>
    call(toolUseId, toolName, input, {
      status: "succeeded",
      ...(structured === undefined ? {} : { structuredOutput: structured }),
    })

  it("takes one step, where the agent first planned", () => {
    const steps = [
      step("r", "Read"),
      step("a", "TaskCreate"),
      step("e", "Edit"),
      step("b", "TaskUpdate"),
    ]
    expect(withOnePlanStep(steps)).toEqual([steps[0], steps[1], steps[2]])
    const none = [step("r", "Read")]
    expect(withOnePlanStep(none)).toBe(none)
  })

  it("is the list as that turn left it, whatever came later", () => {
    const calls = [
      done("a", "TaskCreate", { subject: "Read" }, { task: { id: "1" } }),
      done("b", "TaskCreate", { subject: "Fix" }, { task: { id: "2" } }),
      done("c", "TaskUpdate", { taskId: "1", status: "completed" }),
      done("d", "TaskUpdate", { taskId: "2", status: "completed" }),
    ]
    const toolCalls = Object.fromEntries(calls.map((each) => [each.toolUseId, each]))
    const plan = planOfSteps([step("b", "TaskCreate"), step("c", "TaskUpdate")], toolCalls)
    expect(plan?.items.map((item) => item.status)).toEqual(["completed", "pending"])
    expect(planOfSteps([step("r", "Read")], toolCalls)).toBeUndefined()
  })

  it("keeps a sub-agent's list apart", () => {
    const theirs = call(
      "t",
      "TodoWrite",
      { todos: [{ content: "Theirs", status: "pending" }] },
      { status: "succeeded", parentToolUseId: "agent" },
    )
    const mine = done("m", "TodoWrite", { todos: [{ content: "Mine", status: "pending" }] })
    const toolCalls = { m: mine, t: theirs }
    expect(planOfSteps([step("t", "TodoWrite")], toolCalls)?.items[0]?.text).toBe("Theirs")
    expect(planOfSteps([step("m", "TodoWrite")], toolCalls)?.items[0]?.text).toBe("Mine")
  })

  it("says the current step while it runs, and the tally afterwards", () => {
    const { items } = todos(1)
    expect(planLine(items, true)).toBe("2 of 2: Running the tests")
    expect(planLine(items, false)).toBe("1 of 2 done")
  })
})
