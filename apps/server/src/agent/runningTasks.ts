import { activityOf, type RunningTask, type RunningTaskKind } from "@humanity/contracts"
import { Option, Schema } from "effect"
import { decode } from "../unknown.ts"

export interface LiveTask {
  readonly id: string
  readonly toolUseId: string | null
  readonly parentId: string | null
  readonly kind: RunningTaskKind
  readonly title: string
  readonly agentType: string | null
  readonly background: boolean
}

export type TasksChange =
  | { readonly _tag: "Background"; readonly tasks: ReadonlyArray<LiveTask> }
  | { readonly _tag: "Started"; readonly task: LiveTask }
  | { readonly _tag: "Progress"; readonly id: string; readonly activity: string | null }
  | {
      readonly _tag: "Updated"
      readonly id: string
      readonly title: string | undefined
      readonly background: boolean | undefined
    }
  | { readonly _tag: "Ended"; readonly id: string }

const optional = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema))

const taskFields = {
  task_id: Schema.String,
  description: optional(Schema.String),
  task_type: optional(Schema.String),
  subagent_type: optional(Schema.String),
  parent_task_id: optional(Schema.String),
  ambient: optional(Schema.Boolean),
}

const decodeBackground = decode(
  Schema.Struct({
    type: Schema.Literal("system"),
    subtype: Schema.Literal("background_tasks_changed"),
    tasks: Schema.Array(Schema.Struct(taskFields)),
  }),
)
const decodeStarted = decode(
  Schema.Struct({
    type: Schema.Literal("system"),
    subtype: Schema.Literal("task_started"),
    ...taskFields,
    tool_use_id: optional(Schema.String),
    is_backgrounded: optional(Schema.Boolean),
    skip_transcript: optional(Schema.Boolean),
  }),
)
const decodeProgress = decode(
  Schema.Struct({
    type: Schema.Literal("system"),
    subtype: Schema.Literal("task_progress"),
    task_id: Schema.String,
    last_tool_name: optional(Schema.String),
    summary: optional(Schema.String),
  }),
)
const decodeUpdated = decode(
  Schema.Struct({
    type: Schema.Literal("system"),
    subtype: Schema.Literal("task_updated"),
    task_id: Schema.String,
    patch: Schema.Struct({
      status: optional(Schema.String),
      description: optional(Schema.String),
      is_backgrounded: optional(Schema.Boolean),
    }),
  }),
)
const decodeEnded = decode(
  Schema.Struct({
    type: Schema.Literal("system"),
    subtype: Schema.Literal("task_notification"),
    task_id: Schema.String,
  }),
)

const ENDED_STATUSES: ReadonlyArray<string> = ["completed", "failed", "killed"]

const kindOf = (taskType: string | null | undefined): RunningTaskKind => {
  if (taskType == null) return "other"
  if (/agent|teammate/.test(taskType)) return "agent"
  return /bash|shell|monitor/.test(taskType) ? "command" : "other"
}

const KIND_TITLE: Readonly<Record<RunningTaskKind, string>> = {
  agent: "Sub-agent",
  command: "Command",
  other: "Background task",
}

const taskOf = (
  raw: {
    readonly task_id: string
    readonly description?: string | null | undefined
    readonly task_type?: string | null | undefined
    readonly subagent_type?: string | null | undefined
    readonly parent_task_id?: string | null | undefined
  },
  toolUseId: string | null,
  background: boolean,
): LiveTask => {
  const kind = kindOf(raw.task_type)
  const title = raw.description?.trim() ?? ""
  return {
    id: raw.task_id,
    toolUseId,
    parentId: raw.parent_task_id ?? null,
    kind,
    title: title === "" ? KIND_TITLE[kind] : title,
    agentType: raw.subagent_type ?? null,
    background,
  }
}

export const tasksChangeOf = (raw: unknown): TasksChange | undefined => {
  const background = decodeBackground(raw)
  if (Option.isSome(background)) {
    return {
      _tag: "Background",
      tasks: background.value.tasks
        .filter((task) => task.ambient !== true)
        .map((task) => taskOf(task, null, true)),
    }
  }
  const started = decodeStarted(raw)
  if (Option.isSome(started)) {
    const { ambient, skip_transcript, is_backgrounded, tool_use_id } = started.value
    return ambient === true || skip_transcript === true
      ? { _tag: "Ended", id: started.value.task_id }
      : {
          _tag: "Started",
          task: taskOf(started.value, tool_use_id ?? null, is_backgrounded === true),
        }
  }
  const progress = decodeProgress(raw)
  if (Option.isSome(progress)) {
    const { task_id, last_tool_name, summary } = progress.value
    return {
      _tag: "Progress",
      id: task_id,
      activity:
        summary != null && summary.trim() !== ""
          ? summary.trim()
          : last_tool_name == null
            ? null
            : activityOf(last_tool_name, {}),
    }
  }
  const updated = decodeUpdated(raw)
  if (Option.isSome(updated)) {
    const { task_id, patch } = updated.value
    return patch.status != null && ENDED_STATUSES.includes(patch.status)
      ? { _tag: "Ended", id: task_id }
      : {
          _tag: "Updated",
          id: task_id,
          title: patch.description?.trim() || undefined,
          background: patch.is_backgrounded ?? undefined,
        }
  }
  const ended = decodeEnded(raw)
  return Option.isSome(ended) ? { _tag: "Ended", id: ended.value.task_id } : undefined
}

export interface TrackedTask extends LiveTask {
  readonly activity: string | null
  readonly startedAt: string
}

export type TrackedTasks = ReadonlyMap<string, TrackedTask>

export const NO_TASKS: TrackedTasks = new Map()

const without = (tasks: TrackedTasks, id: string): TrackedTasks => {
  if (!tasks.has(id)) return tasks
  const next = new Map(tasks)
  next.delete(id)
  return next
}

const patched = (
  tasks: TrackedTasks,
  id: string,
  change: (task: TrackedTask) => TrackedTask,
): TrackedTasks => {
  const found = tasks.get(id)
  return found === undefined ? tasks : new Map(tasks).set(id, change(found))
}

export const applyTasksChange = (
  tasks: TrackedTasks,
  change: TasksChange,
  now: string,
): TrackedTasks => {
  switch (change._tag) {
    case "Background": {
      const live = new Map(change.tasks.map((task) => [task.id, task]))
      const next = new Map<string, TrackedTask>()
      for (const [id, task] of tasks) {
        const listed = live.get(id)
        if (listed !== undefined) {
          next.set(id, { ...task, background: true, parentId: listed.parentId })
        } else if (!task.background) next.set(id, task)
      }
      for (const [id, task] of live) {
        if (!next.has(id)) next.set(id, { ...task, activity: null, startedAt: now })
      }
      return next
    }
    case "Started": {
      const known = tasks.get(change.task.id)
      return new Map(tasks).set(change.task.id, {
        ...change.task,
        background: change.task.background || known?.background === true,
        activity: known?.activity ?? null,
        startedAt: known?.startedAt ?? now,
      })
    }
    case "Progress":
      return patched(tasks, change.id, (task) => ({
        ...task,
        activity: change.activity ?? task.activity,
      }))
    case "Updated":
      return patched(tasks, change.id, (task) => ({
        ...task,
        title: change.title ?? task.title,
        background: change.background ?? task.background,
      }))
    case "Ended":
      return without(tasks, change.id)
  }
}

export const onlyBackground = (tasks: TrackedTasks): TrackedTasks =>
  [...tasks.values()].every((task) => task.background)
    ? tasks
    : new Map([...tasks].filter(([, task]) => task.background))

export const runningTasksOf = (tasks: TrackedTasks): ReadonlyArray<RunningTask> =>
  [...tasks.values()]
    .filter((task) => task.parentId === null || !tasks.has(task.parentId))
    .map(({ id, toolUseId, kind, title, agentType, background, activity, startedAt }) => ({
      id,
      toolUseId,
      kind,
      title,
      agentType,
      background,
      activity,
      startedAt,
    }))
