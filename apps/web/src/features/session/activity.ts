import {
  type TranscriptApproval,
  type ChatMessage,
  isPendingApproval,
  isShellTool,
  type RunningTask,
  type RunningTaskKind,
  type TodoList,
  type ToolCall,
} from "@humanity/contracts"
import { stringField } from "@/features/tools/inputs"
import { isBusy, type SessionView } from "./state.ts"

const SUB_AGENT_TOOLS: ReadonlyArray<string> = ["Task", "Agent"]

const SETTLES_MS = 2000

export interface RunningItem {
  readonly key: string
  readonly taskId: string | undefined
  readonly kind: RunningTaskKind
  readonly title: string
  readonly detail: string | undefined
  readonly startedAt: string
  readonly background: boolean
}

export interface ThreadActivity {
  readonly plan: TodoList | undefined
  readonly tasks: ReadonlyArray<RunningTask>
  readonly calls: ReadonlyArray<ToolCall>
}

export const turnStartOf = (messages: ReadonlyArray<ChatMessage>): string | undefined => {
  let start: string | undefined
  for (let i = messages.length - 1; i >= 0; i--) {
    const { content, createdAt } = messages[i]!
    if (content._tag === "result") return start ?? createdAt
    if (content._tag === "user") start = createdAt
  }
  return start
}

const waitsForHuman = (approvals: ReadonlyArray<TranscriptApproval>, toolUseId: string): boolean =>
  approvals.some(
    (approval) =>
      isPendingApproval(approval) &&
      (approval._tag === "change" ? approval.change : approval.confirmation).toolUseId ===
        toolUseId,
  )

const kindOf = (toolName: string): RunningTaskKind | undefined =>
  SUB_AGENT_TOOLS.includes(toolName) ? "agent" : isShellTool(toolName) ? "command" : undefined

export const activityOfThread = (
  view: Pick<SessionView, "session" | "messages" | "todos" | "tasks" | "toolCalls" | "approvals">,
): ThreadActivity => {
  const busy = isBusy(view.session.status)
  const start = turnStartOf(view.messages)
  const current = view.todos !== null && (start === undefined || view.todos.updatedAt >= start)
  return {
    plan: busy && current ? (view.todos ?? undefined) : undefined,
    tasks: view.tasks,
    calls: busy
      ? Object.values(view.toolCalls).filter(
          (call) =>
            call.status === "running" &&
            call.parentToolUseId == null &&
            kindOf(call.toolName) !== undefined &&
            !waitsForHuman(view.approvals, call.toolUseId),
        )
      : [],
  }
}

const itemOfTask = (task: RunningTask): RunningItem => ({
  key: task.id,
  taskId: task.id,
  kind: task.kind,
  title: task.title,
  detail: task.activity ?? task.agentType ?? undefined,
  startedAt: task.startedAt,
  background: task.background,
})

const itemOfCall = (call: ToolCall): RunningItem => ({
  key: call.toolUseId,
  taskId: undefined,
  kind: kindOf(call.toolName) ?? "other",
  title:
    stringField(call.input, "description") ?? stringField(call.input, "command") ?? call.toolName,
  detail: stringField(call.input, "subagent_type"),
  startedAt: call.startedAt,
  background: false,
})

export const runningItems = (
  { tasks, calls }: Pick<ThreadActivity, "tasks" | "calls">,
  now: number,
): ReadonlyArray<RunningItem> => {
  const known = new Set(tasks.flatMap((task) => task.toolUseId ?? []))
  const items = [
    ...tasks.map(itemOfTask),
    ...calls
      .filter(
        (call) => !known.has(call.toolUseId) && now - Date.parse(call.startedAt) >= SETTLES_MS,
      )
      .map(itemOfCall),
  ]
  return items.length > 1 || items.some((item) => item.background)
    ? items.toSorted((a, b) => a.startedAt.localeCompare(b.startedAt))
    : []
}

export const besideTurn = (items: ReadonlyArray<RunningItem>): ReadonlyArray<RunningItem> =>
  items.filter((item) => item.background && item.kind !== "agent")
