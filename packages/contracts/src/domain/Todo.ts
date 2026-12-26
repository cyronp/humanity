import { Schema } from "effect"
import type { ToolCall } from "./Session.ts"

export const TODO_WRITE_TOOL = "TodoWrite"

export const TASK_CREATE_TOOL = "TaskCreate"

export const TASK_UPDATE_TOOL = "TaskUpdate"

export const TASK_LIST_TOOL = "TaskList"

export const TASK_GET_TOOL = "TaskGet"

export const TODO_TOOLS: ReadonlyArray<string> = [
  TODO_WRITE_TOOL,
  TASK_CREATE_TOOL,
  TASK_UPDATE_TOOL,
  TASK_LIST_TOOL,
  TASK_GET_TOOL,
]

export const isTodoTool = (toolName: string): boolean => TODO_TOOLS.includes(toolName)

export const TodoStatus = Schema.Literals(["pending", "in_progress", "completed"])
export type TodoStatus = typeof TodoStatus.Type

export const Todo = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  doing: Schema.optional(Schema.String),
  status: TodoStatus,
})
export type Todo = typeof Todo.Type

export const TodoList = Schema.Struct({
  items: Schema.Array(Todo),
  updatedAt: Schema.String,
})
export type TodoList = typeof TodoList.Type

export type TodoCall = Pick<
  ToolCall,
  "toolName" | "input" | "output" | "structuredOutput" | "status"
>

const isStatus = Schema.is(TodoStatus)

const fieldOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null
    ? (value as Readonly<Record<string, unknown>>)[key]
    : undefined

const textOf = (value: unknown, key: string): string | undefined => {
  const field = fieldOf(value, key)
  return typeof field === "string" && field.trim() !== "" ? field.trim() : undefined
}

const todo = (
  id: string,
  text: string,
  status: TodoStatus,
  doing: string | undefined = undefined,
): Todo => ({ id, text, status, ...(doing === undefined ? {} : { doing }) })

const written = (input: unknown): ReadonlyArray<Todo> | undefined => {
  const todos = fieldOf(input, "todos")
  if (!Array.isArray(todos)) return undefined
  return todos.flatMap((each: unknown, index) => {
    const text = textOf(each, "content")
    const status = fieldOf(each, "status")
    return text === undefined
      ? []
      : [
          todo(
            String(index + 1),
            text,
            isStatus(status) ? status : "pending",
            textOf(each, "activeForm"),
          ),
        ]
  })
}

const allDone = (todos: ReadonlyArray<Todo>): boolean =>
  todos.every((each) => each.status === "completed")

const createdId = (call: TodoCall): string | undefined =>
  textOf(fieldOf(call.structuredOutput, "task"), "id") ??
  /#([\w-]+)/.exec(call.output?.content ?? "")?.[1]

const created = (todos: ReadonlyArray<Todo>, call: TodoCall): ReadonlyArray<Todo> => {
  const text = textOf(call.input, "subject")
  if (text === undefined) return todos
  const kept = allDone(todos) ? [] : todos
  const id = createdId(call) ?? `new-${kept.length + 1}`
  return [
    ...kept.filter((each) => each.id !== id),
    todo(id, text, "pending", textOf(call.input, "activeForm")),
  ]
}

const updated = (todos: ReadonlyArray<Todo>, call: TodoCall): ReadonlyArray<Todo> => {
  const id = textOf(call.input, "taskId")
  if (id === undefined || fieldOf(call.structuredOutput, "success") === false) return todos
  const status = fieldOf(call.input, "status")
  if (status === "deleted") return todos.filter((each) => each.id !== id)
  return todos.map((each) =>
    each.id === id
      ? todo(
          id,
          textOf(call.input, "subject") ?? each.text,
          isStatus(status) ? status : each.status,
          textOf(call.input, "activeForm") ?? each.doing,
        )
      : each,
  )
}

const listed = (todos: ReadonlyArray<Todo>, call: TodoCall): ReadonlyArray<Todo> => {
  const tasks = fieldOf(call.structuredOutput, "tasks")
  if (!Array.isArray(tasks)) return todos
  const doing = new Map(todos.map((each) => [each.id, each.doing]))
  return tasks.flatMap((each: unknown) => {
    const id = textOf(each, "id")
    const text = textOf(each, "subject")
    const status = fieldOf(each, "status")
    return id === undefined || text === undefined
      ? []
      : [todo(id, text, isStatus(status) ? status : "pending", doing.get(id))]
  })
}

export const applyTodoCall = (todos: ReadonlyArray<Todo>, call: TodoCall): ReadonlyArray<Todo> => {
  if (call.status !== "succeeded") return todos
  switch (call.toolName) {
    case TODO_WRITE_TOOL:
      return written(call.input) ?? todos
    case TASK_CREATE_TOOL:
      return created(todos, call)
    case TASK_UPDATE_TOOL:
      return updated(todos, call)
    case TASK_LIST_TOOL:
      return listed(todos, call)
    default:
      return todos
  }
}

export const todoListOf = (calls: ReadonlyArray<ToolCall>): TodoList | null => {
  let items: ReadonlyArray<Todo> = []
  let updatedAt: string | undefined
  for (const call of calls) {
    if (!isTodoTool(call.toolName) || call.parentToolUseId != null) continue
    const next = applyTodoCall(items, call)
    if (next === items) continue
    items = next
    updatedAt = call.finishedAt ?? call.startedAt
  }
  return updatedAt === undefined || items.length === 0 ? null : { items, updatedAt }
}

export interface TodoProgress {
  readonly done: number
  readonly total: number
  readonly current: Todo | undefined
}

export const todoProgress = (items: ReadonlyArray<Todo>): TodoProgress => ({
  done: items.filter((each) => each.status === "completed").length,
  total: items.length,
  current:
    items.find((each) => each.status === "in_progress") ??
    items.find((each) => each.status === "pending"),
})

export const todoStep = ({ done, total, current }: TodoProgress): string =>
  current === undefined ? `${done} of ${total} done` : `${done + 1} of ${total}`

export const todoNow = ({ current }: TodoProgress): string | undefined =>
  current === undefined
    ? undefined
    : current.status === "in_progress"
      ? (current.doing ?? current.text)
      : current.text
