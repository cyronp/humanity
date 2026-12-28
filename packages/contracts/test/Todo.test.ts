import { describe, expect, it } from "vitest"
import {
  SessionId,
  todoListOf,
  todoNow,
  todoProgress,
  todoStep,
  type ToolCall,
} from "../src/index.ts"

let at = 0
const call = (toolName: string, input: unknown, extra: Partial<ToolCall> = {}): ToolCall => {
  at += 1
  const time = `2026-12-26T10:00:${String(at).padStart(2, "0")}.000Z`
  return {
    id: `call-${at}`,
    sessionId: SessionId.make("s1"),
    toolUseId: `toolu-${at}`,
    toolName,
    input,
    output: null,
    status: "succeeded",
    startedAt: time,
    finishedAt: time,
    ...extra,
  }
}

const create = (id: string, subject: string, activeForm?: string) =>
  call(
    "TaskCreate",
    { subject, description: "", ...(activeForm === undefined ? {} : { activeForm }) },
    { structuredOutput: { task: { id, subject } } },
  )

const update = (taskId: string, changes: Record<string, unknown>) =>
  call("TaskUpdate", { taskId, ...changes }, { structuredOutput: { success: true, taskId } })

const textsOf = (calls: ReadonlyArray<ToolCall>) =>
  todoListOf(calls)?.items.map((item) => `${item.id}:${item.text}:${item.status}`)

describe("todoListOf", () => {
  it("is the last list a TodoWrite left", () => {
    const list = todoListOf([
      call("TodoWrite", { todos: [{ content: "Old", status: "pending" }] }),
      call("Read", { file_path: "a.ts" }),
      call("TodoWrite", {
        todos: [
          { content: "Read the code", status: "completed", activeForm: "Reading the code" },
          { content: "Run the tests", status: "in_progress", activeForm: "Running the tests" },
          { content: "", status: "pending" },
          { content: "Write it up", status: "someday" },
        ],
      }),
    ])
    expect(list?.items).toEqual([
      { id: "1", text: "Read the code", doing: "Reading the code", status: "completed" },
      { id: "2", text: "Run the tests", doing: "Running the tests", status: "in_progress" },
      { id: "4", text: "Write it up", status: "pending" },
    ])
  })

  it("follows a list kept one task at a time", () => {
    const calls = [create("1", "Read"), create("2", "Fix", "Fixing"), create("3", "Skip")]
    expect(textsOf(calls)).toEqual(["1:Read:pending", "2:Fix:pending", "3:Skip:pending"])
    expect(
      textsOf([
        ...calls,
        update("1", { status: "completed" }),
        update("2", { status: "in_progress", subject: "Fix the bug" }),
        update("3", { status: "deleted" }),
        update("9", { status: "completed" }),
      ]),
    ).toEqual(["1:Read:completed", "2:Fix the bug:in_progress"])
  })

  it("starts over when the agent plans again after finishing everything", () => {
    expect(
      textsOf([create("1", "Read"), update("1", { status: "completed" }), create("2", "Ship")]),
    ).toEqual(["2:Ship:pending"])
  })

  it("takes the agent's own list as the truth, keeping what each step is called while it runs", () => {
    const list = todoListOf([
      create("1", "Fix", "Fixing"),
      call(
        "TaskList",
        {},
        {
          structuredOutput: {
            tasks: [
              { id: "1", subject: "Fix", status: "in_progress", blockedBy: [] },
              { id: "2", subject: "Added elsewhere", status: "pending", blockedBy: ["1"] },
            ],
          },
        },
      ),
    ])
    expect(list?.items).toEqual([
      { id: "1", text: "Fix", doing: "Fixing", status: "in_progress" },
      { id: "2", text: "Added elsewhere", status: "pending" },
    ])
  })

  it("reads the new task's number from the reply when there is nothing structured", () => {
    const made = call(
      "TaskCreate",
      { subject: "Fix" },
      {
        output: { toolUseId: "t", content: "Task #7 created successfully: Fix", isError: false },
      },
    )
    expect(textsOf([made, update("7", { status: "completed" })])).toEqual(["7:Fix:completed"])
  })

  it("ignores calls that did not go through and a sub-agent's own list", () => {
    const mine = call("TodoWrite", { todos: [{ content: "Mine", status: "pending" }] })
    expect(
      textsOf([
        mine,
        call("TodoWrite", { todos: [] }, { status: "denied" }),
        call("TodoWrite", { todos: [{ content: "Theirs" }] }, { parentToolUseId: "agent" }),
        call("TodoWrite", { nothing: true }),
      ]),
    ).toEqual(["1:Mine:pending"])
  })

  it("is nothing when there is no list, or an emptied one", () => {
    expect(todoListOf([])).toBeNull()
    expect(todoListOf([call("TodoWrite", { todos: [] })])).toBeNull()
  })
})

describe("todoProgress", () => {
  const items = [
    { id: "1", text: "Read", status: "completed" },
    { id: "2", text: "Test", doing: "Running the tests", status: "in_progress" },
    { id: "3", text: "Ship", status: "pending" },
  ] as const

  it("says which step the agent is on, and what it is doing", () => {
    const progress = todoProgress(items)
    expect([todoStep(progress), todoNow(progress)]).toEqual(["2 of 3", "Running the tests"])
  })

  it("names the next step between two, and says when all are done", () => {
    const [first, , last] = items
    const between = todoProgress([first, last])
    expect([todoStep(between), todoNow(between)]).toEqual(["2 of 2", "Ship"])
    const all = todoProgress([first])
    expect([todoStep(all), todoNow(all)]).toEqual(["1 of 1 done", undefined])
  })
})
