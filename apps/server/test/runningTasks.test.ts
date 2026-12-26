import { describe, expect, it } from "vitest"
import { normalizeSdkMessage } from "../src/agent/normalize.ts"
import {
  applyTasksChange,
  NO_TASKS,
  onlyBackground,
  runningTasksOf,
  tasksChangeOf,
  type TrackedTasks,
} from "../src/agent/runningTasks.ts"

const system = (subtype: string, fields: Record<string, unknown>) => ({
  type: "system",
  subtype,
  uuid: "u",
  session_id: "s",
  ...fields,
})

const started = (task_id: string, fields: Record<string, unknown> = {}) =>
  system("task_started", { task_id, description: `Task ${task_id}`, ...fields })

const after = (messages: ReadonlyArray<unknown>, from: TrackedTasks = NO_TASKS): TrackedTasks =>
  messages.reduce<TrackedTasks>((tasks, message, index) => {
    const change = tasksChangeOf(message)
    return change === undefined ? tasks : applyTasksChange(tasks, change, `t${index}`)
  }, from)

describe("tasksChangeOf", () => {
  it("reads only the agent's task messages", () => {
    expect(tasksChangeOf(system("init", { model: "m" }))).toBeUndefined()
    expect(tasksChangeOf({ type: "assistant" })).toBeUndefined()
    expect(normalizeSdkMessage(started("a"))._tag).toBe("Tasks")
  })

  it("says what kind of work a task is", () => {
    const kinds = [
      "local_agent",
      "in_process_teammate",
      "local_bash",
      "monitor_mcp",
      "local_workflow",
    ]
    expect(
      runningTasksOf(
        after(kinds.map((task_type, index) => started(String(index), { task_type }))),
      ).map((task) => task.kind),
    ).toEqual(["agent", "agent", "command", "command", "other"])
  })
})

describe("the tasks an agent has running", () => {
  it("keeps when a task started and what it is doing", () => {
    const tasks = after([
      started("a", { task_type: "local_agent", subagent_type: "Explore", tool_use_id: "toolu" }),
      system("task_progress", { task_id: "a", last_tool_name: "Grep" }),
      system("task_progress", { task_id: "unknown", last_tool_name: "Grep" }),
      system("task_updated", { task_id: "a", patch: { is_backgrounded: true } }),
    ])
    expect(runningTasksOf(tasks)).toEqual([
      {
        id: "a",
        toolUseId: "toolu",
        kind: "agent",
        title: "Task a",
        agentType: "Explore",
        background: true,
        activity: "Searching the code",
        startedAt: "t0",
      },
    ])
  })

  it("prefers the agent's own words about its progress", () => {
    const tasks = after([
      started("a"),
      system("task_progress", { task_id: "a", last_tool_name: "Grep", summary: "Reading auth" }),
      system("task_progress", { task_id: "a" }),
    ])
    expect(runningTasksOf(tasks)[0]?.activity).toBe("Reading auth")
  })

  it("lets a task go when it ends, however that is said", () => {
    const running = after([started("a"), started("b"), started("c")])
    const left = after(
      [
        system("task_notification", { task_id: "a", status: "completed", summary: "" }),
        system("task_updated", { task_id: "b", patch: { status: "killed" } }),
        system("task_updated", { task_id: "c", patch: { status: "running" } }),
      ],
      running,
    )
    expect([...left.keys()]).toEqual(["c"])
  })

  it("follows the full list of background tasks, and leaves the others alone", () => {
    const tasks = after([
      started("front"),
      started("server", { is_backgrounded: true }),
      started("moved"),
      system("background_tasks_changed", {
        tasks: [
          { task_id: "moved", task_type: "local_bash", description: "Moved" },
          { task_id: "new", task_type: "local_bash", description: "npm run dev" },
          { task_id: "hidden", task_type: "local_bash", description: "Hidden", ambient: true },
        ],
      }),
    ])
    expect(
      runningTasksOf(tasks).map(({ id, title, background }) => [id, title, background]),
    ).toEqual([
      ["front", "Task front", false],
      ["moved", "Task moved", true],
      ["new", "npm run dev", true],
    ])
    expect([...onlyBackground(tasks).keys()]).toEqual(["moved", "new"])
  })

  it("leaves out what the agent keeps for itself, and a task's own helpers", () => {
    const tasks = after([
      started("own", { ambient: true }),
      started("quiet", { skip_transcript: true }),
      started("a", { task_type: "local_agent" }),
      started("child", { parent_task_id: "a" }),
      started("orphan", { parent_task_id: "gone" }),
    ])
    expect(runningTasksOf(tasks).map((task) => task.id)).toEqual(["a", "orphan"])
  })

  it("changes nothing when a message is about a task it does not know", () => {
    const tasks = after([started("a")])
    expect(after([system("task_notification", { task_id: "z" })], tasks)).toBe(tasks)
    expect(onlyBackground(after([started("b", { is_backgrounded: true })])).size).toBe(1)
  })
})
