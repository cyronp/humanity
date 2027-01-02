import {
  type AgentCommand,
  type AgentComment,
  type Approval,
  ChangeId,
  type ChatMessage,
  ConfirmationId,
  DEFAULT_PROJECT_SETTINGS,
  type FileDiff,
  type MessageContent,
  type Project,
  ProjectId,
  type RunningTask,
  type Session,
  type SessionEvent,
  SessionId,
  type ThreadGoal,
  type TodoList,
  type ToolCall,
  type TurnChanges,
} from "@humanity/contracts"
import { computeHunks } from "@humanity/diff"
import type { GitView, ShelfState } from "@/features/session/panel/shelf"
import type { MockHandlers } from "./mockSocket.ts"

const BASE = Math.floor(Date.now() / 60_000) * 60_000

export const at = (minutes: number): string => new Date(BASE + minutes * 60_000).toISOString()

export const project = (
  overrides: Omit<Partial<Project>, "id"> & { readonly id: string },
): Project => ({
  name: "acme-dashboard",
  localPath: "C:/Users/dev/code/acme-dashboard",
  githubFullName: "acme/dashboard",
  gitlab: null,
  defaultBranch: "main",
  defaultAutonomy: null,
  settings: DEFAULT_PROJECT_SETTINGS,
  createdAt: at(-60 * 24 * 30),
  ...overrides,
  id: ProjectId.make(overrides.id),
})

export const session = (
  overrides: Omit<Partial<Session>, "id" | "projectId" | "parentId"> & {
    readonly id: string
    readonly projectId: string
    readonly parentId?: string | null
  },
): Session => ({
  provider: "claude-code",
  sdkSessionId: "sdk-1",
  title: "Untitled",
  branch: "main",
  worktreePath: "C:/Users/dev/code/acme-dashboard",
  inWorktree: false,
  model: "opus",
  effort: null,
  accountId: null,
  autonomy: "auto",
  status: "idle",
  origin: "humanity",
  createdAt: at(-40),
  updatedAt: at(-2),
  ...overrides,
  id: SessionId.make(overrides.id),
  projectId: ProjectId.make(overrides.projectId),
  parentId:
    overrides.parentId === undefined || overrides.parentId === null
      ? null
      : SessionId.make(overrides.parentId),
})

let messageCount = 0

export const message = (
  sessionId: string,
  content: MessageContent,
  minute: number,
): ChatMessage => {
  messageCount += 1
  return {
    id: `msg-${messageCount}`,
    sessionId: SessionId.make(sessionId),
    content,
    createdAt: at(minute),
  }
}

export const userText = (sessionId: string, text: string, minute: number) =>
  message(sessionId, { _tag: "user", text }, minute)

export const assistantText = (sessionId: string, text: string, minute: number) =>
  message(
    sessionId,
    { _tag: "assistant", blocks: [{ _tag: "text", text }], parentToolUseId: null },
    minute,
  )

export interface ToolStep {
  readonly id: string
  readonly name: string
  readonly input: unknown
  readonly output?: string
  readonly status?: ToolCall["status"]
  readonly structured?: unknown
}

export const toolTurn = (
  sessionId: string,
  steps: ReadonlyArray<ToolStep>,
  minute: number,
): {
  readonly messages: ReadonlyArray<ChatMessage>
  readonly toolCalls: ReadonlyArray<ToolCall>
} => {
  const messages: Array<ChatMessage> = []
  const toolCalls: Array<ToolCall> = []
  steps.forEach((step, index) => {
    const startedAt = at(minute + index * 0.2)
    messages.push(
      message(
        sessionId,
        {
          _tag: "assistant",
          blocks: [
            { _tag: "tool_use", toolUseId: step.id, toolName: step.name, input: step.input },
          ],
          parentToolUseId: null,
        },
        minute + index * 0.2,
      ),
    )
    const running = step.status === "running"
    if (!running) {
      messages.push(
        message(
          sessionId,
          {
            _tag: "tool_results",
            results: [
              {
                toolUseId: step.id,
                content: step.output ?? "",
                isError: step.status === "failed",
              },
            ],
            parentToolUseId: null,
          },
          minute + index * 0.2 + 0.1,
        ),
      )
    }
    toolCalls.push({
      id: `call-${step.id}`,
      sessionId: SessionId.make(sessionId),
      toolUseId: step.id,
      toolName: step.name,
      input: step.input,
      output: running
        ? null
        : { toolUseId: step.id, content: step.output ?? "", isError: step.status === "failed" },
      ...(step.structured === undefined ? {} : { structuredOutput: step.structured }),
      status: step.status ?? "succeeded",
      startedAt,
      finishedAt: running ? null : at(minute + index * 0.2 + 0.1),
    })
  })
  return { messages, toolCalls }
}

export const turnResult = (sessionId: string, minute: number, durationMs = 94_000) =>
  message(
    sessionId,
    {
      _tag: "result",
      subtype: "success",
      isError: false,
      text: null,
      durationMs,
      numTurns: 6,
      costUsd: 0.42,
      usage: {
        inputTokens: 18_400,
        outputTokens: 3_120,
        cacheReadTokens: 96_000,
        cacheCreationTokens: 7_200,
      },
    },
    minute,
  )

export const changeApproval = (options: {
  readonly id: string
  readonly sessionId: string
  readonly toolUseId: string
  readonly filePath: string
  readonly original: string
  readonly proposed: string
  readonly toolName?: string
}): Approval => ({
  _tag: "change",
  change: {
    id: ChangeId.make(options.id),
    sessionId: SessionId.make(options.sessionId),
    toolUseId: options.toolUseId,
    toolName: options.toolName ?? "Edit",
    filePath: options.filePath,
    kind: options.original === "" ? "create" : "modify",
    originalContent: options.original,
    proposedContent: options.proposed,
    hunks: computeHunks(options.original, options.proposed, { idPrefix: options.id }),
    status: "pending",
    createdAt: at(-1),
  },
})

export const confirmationApproval = (options: {
  readonly id: string
  readonly sessionId: string
  readonly toolUseId: string
  readonly toolName: string
  readonly input: unknown
}): Approval => ({
  _tag: "confirmation",
  confirmation: {
    id: ConfirmationId.make(options.id),
    sessionId: SessionId.make(options.sessionId),
    toolUseId: options.toolUseId,
    toolName: options.toolName,
    input: options.input,
    status: "pending",
    createdAt: at(-1),
  },
})

export const snapshot = (options: {
  readonly session: Session
  readonly messages: ReadonlyArray<ChatMessage>
  readonly toolCalls?: ReadonlyArray<ToolCall>
  readonly approvals?: ReadonlyArray<Approval>
  readonly contextUsed?: number
  readonly turnChanges?: ReadonlyArray<TurnChanges>
  readonly todos?: TodoList
  readonly tasks?: ReadonlyArray<RunningTask>
  readonly agentComments?: ReadonlyArray<AgentComment>
  readonly suggestion?: string
  readonly commands?: ReadonlyArray<AgentCommand>
  readonly goal?: ThreadGoal
}): SessionEvent => ({
  _tag: "Snapshot",
  session: options.session,
  messages: options.messages,
  toolCalls: options.toolCalls ?? [],
  hasEarlier: false,
  approvals: options.approvals ?? [],
  usage: {
    context:
      options.contextUsed === undefined
        ? null
        : { usedTokens: options.contextUsed, maxTokens: 200_000 },
    plan: null,
  },
  turnChanges: options.turnChanges ?? [],
  queued: [],
  todos: options.todos ?? null,
  tasks: options.tasks ?? [],
  agentComments: options.agentComments ?? [],
  suggestion: options.suggestion ?? null,
  commands: options.commands ?? [],
  goal: options.goal ?? null,
})

export interface Scenario {
  readonly path: string
  readonly handlers: MockHandlers
  readonly storage?: Readonly<Record<string, string>>
  readonly before?: () => void
  readonly after?: () => void
}

export const openTools = (
  thread: string,
  shelf: Omit<ShelfState, "open">,
  view: GitView = "changes",
): Readonly<Record<string, string>> => ({
  "humanity.shelves": JSON.stringify({ [thread]: { open: true, ...shelf } }),
  "humanity.git-views": JSON.stringify({ [thread]: view }),
})

export const fileDiff = (
  filePath: string,
  original: string,
  proposed: string,
  kind: FileDiff["kind"] = original === "" ? "create" : "modify",
): FileDiff => ({
  filePath,
  kind,
  binary: false,
  hunks: computeHunks(original, proposed).map(
    ({ index, oldStart, oldLines, newStart, newLines, lines }) => ({
      index,
      oldStart,
      oldLines,
      newStart,
      newLines,
      lines,
    }),
  ),
})
