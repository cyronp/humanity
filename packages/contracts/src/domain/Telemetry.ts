import { Schema } from "effect"
import { forgeCall } from "./ForgeCall.ts"
import { setupCall } from "./SetupCall.ts"
import { type CheckStatus, Forge, PullRequestState, PullRequestWatchUntil } from "./PullRequest.ts"
import { SessionId } from "./Session.ts"
import type { StuckRun } from "./Stuck.ts"
import { isTodoTool, todoNow, type TodoList, todoProgress } from "./Todo.ts"

export const THREAD_FILES_LIMIT = 200

export const CiState = Schema.Literals(["passing", "failing", "pending"])
export type CiState = typeof CiState.Type

export const ThreadStop = Schema.Union([
  Schema.TaggedStruct("human", {}),
  Schema.TaggedStruct("restart", {}),
  Schema.TaggedStruct("limit", {
    resetsAt: Schema.NullOr(Schema.String),
    goesOnAt: Schema.NullOr(Schema.String),
  }),
])
export type ThreadStop = typeof ThreadStop.Type

export const ThreadTelemetry = Schema.Struct({
  sessionId: SessionId,
  pending: Schema.Int,
  activity: Schema.NullOr(Schema.String),
  backgroundAgents: Schema.Int,
  progress: Schema.NullOr(
    Schema.Struct({ done: Schema.Int, total: Schema.Int, step: Schema.String }),
  ),
  stuck: Schema.NullOr(
    Schema.Struct({ key: Schema.String, command: Schema.String, count: Schema.Int }),
  ),
  stopped: Schema.NullOr(ThreadStop),
  diff: Schema.NullOr(
    Schema.Struct({
      files: Schema.Int,
      additions: Schema.Int,
      deletions: Schema.Int,
      paths: Schema.Array(Schema.String),
    }),
  ),
  toReview: Schema.NullOr(
    Schema.Struct({
      files: Schema.Int,
      additions: Schema.Int,
      deletions: Schema.Int,
      commits: Schema.Int,
    }),
  ),
  pullRequest: Schema.NullOr(
    Schema.Struct({
      number: Schema.Int,
      state: PullRequestState,
      ci: Schema.NullOr(CiState),
      own: Schema.Boolean,
      mergesWhenReady: Schema.Boolean,
      forge: Schema.optional(Forge),
      watchedUntil: Schema.optional(PullRequestWatchUntil),
    }),
  ),
})
export type ThreadTelemetry = typeof ThreadTelemetry.Type

const fileName = (path: string) =>
  path
    .split(/[\\/]/)
    .filter((part) => part !== "")
    .pop() ?? path

const field = (input: unknown, key: string): string | undefined => {
  if (typeof input !== "object" || input === null) return undefined
  const value = (input as Record<string, unknown>)[key]
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined
}

const firstLine = (text: string, limit = 48) => {
  const line = text.split("\n")[0]?.trim() ?? ""
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line
}

export const progressOf = (todos: TodoList | null): ThreadTelemetry["progress"] => {
  if (todos === null) return null
  const progress = todoProgress(todos.items)
  const step = todoNow(progress)
  return step === undefined
    ? null
    : { done: progress.done, total: progress.total, step: firstLine(step, 120) }
}

export const stuckOf = (run: StuckRun | undefined): ThreadTelemetry["stuck"] =>
  run === undefined ? null : { key: run.key, command: firstLine(run.command, 60), count: run.count }

const patchedFiles = (input: unknown): ReadonlyArray<string> => {
  if (typeof input !== "object" || input === null) return []
  const changes = (input as Record<string, unknown>)["changes"]
  if (!Array.isArray(changes)) return []
  return changes.flatMap((change: unknown) => {
    const path = field(change, "path")
    return path === undefined ? [] : [path]
  })
}

export const activityOf = (toolName: string, input: unknown): string => {
  const path = field(input, "file_path") ?? field(input, "notebook_path") ?? field(input, "path")
  switch (toolName) {
    case "Read":
      return path === undefined ? "Reading files" : `Reading ${fileName(path)}`
    case "Edit":
    case "MultiEdit":
    case "Write":
    case "NotebookEdit":
      return path === undefined ? "Editing files" : `Editing ${fileName(path)}`
    case "ApplyPatch": {
      const patched = patchedFiles(input)
      const [only] = patched
      return patched.length === 1 && only !== undefined
        ? `Editing ${fileName(only)}`
        : `Editing ${patched.length > 1 ? `${patched.length} files` : "files"}`
    }
    case "Grep":
    case "Glob":
    case "LS":
      return "Searching the code"
    case "WebFetch":
    case "WebSearch":
      return "Reading the web"
    case "Bash":
    case "PowerShell": {
      const command = field(input, "command")
      return command === undefined ? "Running a command" : `Running ${firstLine(command)}`
    }
    case "Task":
    case "Agent":
      return "Running a sub-agent"
    case "AskUserQuestion":
      return "Asking you"
    case "mcp__humanity__run_checks":
      return "Running checks"
    case "mcp__humanity__open_thread":
      return "Opening a thread"
    case "mcp__humanity__thread_search":
      return "Searching threads"
    case "mcp__humanity__thread_read":
      return "Reading a thread"
    case "mcp__humanity__thread_organize":
      return "Organizing a thread"
    case "mcp__humanity__usage_status":
      return "Checking the plan's limits"
    case "mcp__humanity__memory_search":
      return "Searching memory"
    case "mcp__humanity__thread_result":
      return "Waiting for a thread"
  }
  if (isTodoTool(toolName)) return "Planning"
  if (toolName.startsWith("mcp__humanity__terminal_")) return "Using the terminal"
  if (toolName.startsWith("mcp__humanity__preview_")) return "Checking the preview"
  const forge = forgeCall(toolName, input)
  if (forge !== undefined) return forge.doing
  const setup = setupCall(toolName, input)
  if (setup !== undefined) return setup.doing
  if (toolName.startsWith("mcp__")) {
    const [, server, tool] = toolName.split("__")
    return `Using ${server ?? "MCP"}${tool === undefined ? "" : ` · ${tool}`}`
  }
  return `Using ${toolName}`
}

export const ciStateOf = (statuses: ReadonlyArray<CheckStatus>): CiState | null => {
  if (statuses.length === 0) return null
  if (statuses.some((status) => status === "failure" || status === "cancelled")) return "failing"
  if (statuses.some((status) => status === "queued" || status === "running")) return "pending"
  return "passing"
}

export const overlappingFiles = (
  mine: ReadonlyArray<string>,
  theirs: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const set = new Set(theirs)
  return mine.filter((path) => set.has(path))
}
