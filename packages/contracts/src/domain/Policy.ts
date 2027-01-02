import { Schema } from "effect"
import { windowsPath } from "../text.ts"
import { QUESTION_TOOL } from "./Question.ts"
import { TODO_TOOLS } from "./Todo.ts"

export const ToolMode = Schema.Literals(["auto", "review", "confirm"])
export type ToolMode = typeof ToolMode.Type

export const HUMANITY_MCP_SERVER = "humanity"

export const OPEN_THREAD_TOOL_NAME = "open_thread"

export const humanityTool = (name: string) => `mcp__${HUMANITY_MCP_SERVER}__${name}`

export const OPEN_THREAD_TOOL = humanityTool(OPEN_THREAD_TOOL_NAME)

export const ORCHESTRATOR_CAPABILITIES_TOOL_NAME = "orchestrator_capabilities"

export const ORCHESTRATOR_CAPABILITIES_TOOL = humanityTool(ORCHESTRATOR_CAPABILITIES_TOOL_NAME)

export const TOOL_SEARCH_NAME = "tool_search"

export const TOOL_SEARCH_TOOL = humanityTool(TOOL_SEARCH_NAME)

export const TOOL_CALL_NAME = "tool_call"

export const TOOL_CALL_TOOL = humanityTool(TOOL_CALL_NAME)

export const SKILL_TOOL_NAME = "load_skill"

export const SKILL_TOOL = humanityTool(SKILL_TOOL_NAME)

export const THREAD_HISTORY_TOOL_NAME = "thread_history"

export const THREAD_HISTORY_TOOL = humanityTool(THREAD_HISTORY_TOOL_NAME)

export const THREAD_RESULT_TOOL_NAME = "thread_result"

export const THREAD_RESULT_TOOL = humanityTool(THREAD_RESULT_TOOL_NAME)

export const THREAD_CONTROL_TOOL_NAMES = [
  "thread_list",
  "thread_send",
  "thread_diff",
  "thread_cancel",
] as const
export type ThreadControlToolName = (typeof THREAD_CONTROL_TOOL_NAMES)[number]

export const THREAD_CONTROL_TOOLS: ReadonlyArray<string> =
  THREAD_CONTROL_TOOL_NAMES.map(humanityTool)

export const isThreadControlToolName = (name: string): name is ThreadControlToolName =>
  THREAD_CONTROL_TOOL_NAMES.some((each) => each === name)

export const APP_TOOL_NAMES = [
  "thread_search",
  "thread_read",
  "thread_organize",
  "usage_status",
] as const
export type AppToolName = (typeof APP_TOOL_NAMES)[number]

export const APP_TOOLS: ReadonlyArray<string> = APP_TOOL_NAMES.map(humanityTool)

export const isAppToolName = (name: string): name is AppToolName =>
  APP_TOOL_NAMES.some((each) => each === name)

export const SETUP_ASKS = {
  project_update: "ProjectUpdate",
  mcp_server_update: "McpServerUpdate",
  preset_update: "PresetUpdate",
  settings_update: "SettingsUpdate",
  theme_set: "ThemeSet",
  schedule_task: "ScheduleTask",
  worktree_handoff: "WorktreeHandoff",
  request_secret: "SecretRequest",
} as const
export type SetupToolName = keyof typeof SETUP_ASKS

export const SETUP_TOOL_NAMES = [
  "project_update",
  "mcp_server_update",
  "preset_update",
  "settings_update",
  "theme_set",
  "schedule_task",
  "worktree_handoff",
  "request_secret",
] as const satisfies ReadonlyArray<SetupToolName>

export const SETUP_TOOLS: ReadonlyArray<string> = SETUP_TOOL_NAMES.map(humanityTool)

export const isSetupToolName = (name: string): name is SetupToolName =>
  SETUP_TOOL_NAMES.some((each) => each === name)

export const TERMINAL_TOOL_NAMES = [
  "terminal_list",
  "terminal_read",
  "terminal_send",
  "terminal_wait",
  "terminal_open",
  "terminal_close",
  "terminal_restart",
] as const
export type TerminalToolName = (typeof TERMINAL_TOOL_NAMES)[number]

export const TERMINAL_TOOLS: ReadonlyArray<string> = TERMINAL_TOOL_NAMES.map(humanityTool)

export const isTerminalToolName = (name: string): name is TerminalToolName =>
  TERMINAL_TOOL_NAMES.some((each) => each === name)

export const PREVIEW_TOOL_NAMES = [
  "preview_list_servers",
  "preview_navigate",
  "preview_console_errors",
  "preview_screenshot",
  "preview_inspect",
  "preview_act",
  "preview_evaluate",
  "preview_wait_for",
  "preview_resize",
  "preview_record",
] as const
export type PreviewToolName = (typeof PREVIEW_TOOL_NAMES)[number]

export const PREVIEW_TOOLS: ReadonlyArray<string> = PREVIEW_TOOL_NAMES.map(humanityTool)

export const isPreviewToolName = (name: string): name is PreviewToolName =>
  PREVIEW_TOOL_NAMES.some((each) => each === name)

export const PREVIEW_NAVIGATE_TOOL = "PreviewNavigate"

export const PREVIEW_ACT_TOOL = "PreviewAct"

export const PREVIEW_EVALUATE_TOOL = "PreviewEvaluate"

export const CHECK_TOOL_NAMES = ["run_checks", "scan_secrets"] as const
export type CheckToolName = (typeof CHECK_TOOL_NAMES)[number]

export const CHECK_TOOLS: ReadonlyArray<string> = CHECK_TOOL_NAMES.map(humanityTool)

export const isCheckToolName = (name: string): name is CheckToolName =>
  CHECK_TOOL_NAMES.some((each) => each === name)

export const RUN_CHECKS_TOOL = "RunChecks"

export const FORGE_ASKS = {
  pr_create: "PullRequestCreate",
  pr_update: "PullRequestUpdate",
  pr_comment: "PullRequestComment",
  pr_review: "PullRequestReview",
  pr_merge: "PullRequestMerge",
  ci_rerun: "ChecksRerun",
  issue_create: "IssueCreate",
  issue_comment: "IssueComment",
  issue_set_state: "IssueSetState",
} as const
export type ForgeWriteToolName = keyof typeof FORGE_ASKS
export type ForgeAskName = (typeof FORGE_ASKS)[ForgeWriteToolName]

export const isForgeAskName = (name: string): name is ForgeAskName =>
  Object.values(FORGE_ASKS).some((each) => each === name)

export const FORGE_TOOL_NAMES = [
  "pr_status",
  "pr_comments",
  "ci_logs",
  "pr_list",
  "pr_read",
  "pr_watch",
  "issue_list",
  "issue_read",
  "pr_create",
  "pr_update",
  "pr_comment",
  "pr_review",
  "pr_merge",
  "ci_rerun",
  "issue_create",
  "issue_comment",
  "issue_set_state",
] as const
export type ForgeToolName = (typeof FORGE_TOOL_NAMES)[number]

export const FORGE_TOOLS: ReadonlyArray<string> = FORGE_TOOL_NAMES.map(humanityTool)

export const isForgeToolName = (name: string): name is ForgeToolName =>
  FORGE_TOOL_NAMES.some((each) => each === name)

export const VISUAL_TOOL_NAMES = [
  "show_chart",
  "show_numbers",
  "show_comparison",
  "show_timeline",
  "show_page",
] as const
export type VisualToolName = (typeof VISUAL_TOOL_NAMES)[number]

export const VISUAL_TOOLS: ReadonlyArray<string> = VISUAL_TOOL_NAMES.map(humanityTool)

export const isVisualToolName = (name: string): name is VisualToolName =>
  VISUAL_TOOL_NAMES.some((each) => each === name)

export const REVIEW_TOOL_NAMES = ["comment_on_changes", "resolve_comments"] as const
export type ReviewToolName = (typeof REVIEW_TOOL_NAMES)[number]

export const REVIEW_TOOLS: ReadonlyArray<string> = REVIEW_TOOL_NAMES.map(humanityTool)

export const isReviewToolName = (name: string): name is ReviewToolName =>
  REVIEW_TOOL_NAMES.some((each) => each === name)

export const PLAN_TOOL_NAME = "propose_plan"

export const PLAN_TOOL = humanityTool(PLAN_TOOL_NAME)

export const AUTO_TOOLS: ReadonlyArray<string> = [
  "Read",
  "Glob",
  "Grep",
  ...TODO_TOOLS,
  "Skill",
  OPEN_THREAD_TOOL,
  ORCHESTRATOR_CAPABILITIES_TOOL,
  TOOL_SEARCH_TOOL,
  TOOL_CALL_TOOL,
  SKILL_TOOL,
  THREAD_HISTORY_TOOL,
  THREAD_RESULT_TOOL,
  ...THREAD_CONTROL_TOOLS,
  ...APP_TOOLS,
  ...SETUP_TOOLS,
  ...TERMINAL_TOOLS,
  ...PREVIEW_TOOLS,
  ...CHECK_TOOLS,
  ...FORGE_TOOLS,
  ...VISUAL_TOOLS,
  ...REVIEW_TOOLS,
  PLAN_TOOL,
]

/** The tool a call through `tool_call` is for, with its own arguments; any other call is as it came. */
export const calledTool = (
  toolName: string,
  input: unknown,
): { readonly toolName: string; readonly input: unknown } => {
  if (toolName !== TOOL_CALL_TOOL || typeof input !== "object" || input === null) {
    return { toolName, input }
  }
  const { name, arguments: inner } = input as Readonly<Record<string, unknown>>
  if (typeof name !== "string") return { toolName, input }
  const called = humanityTool(name.trim())
  return called !== TOOL_CALL_TOOL && AUTO_TOOLS.includes(called)
    ? { toolName: called, input: toolArguments(inner) }
    : { toolName, input }
}

/** Some models write a tool's arguments as the text of an object. */
export const toolArguments = (given: unknown): unknown => {
  if (given === undefined || given === null) return {}
  if (typeof given !== "string") return given
  try {
    const read: unknown = JSON.parse(given)
    return typeof read === "object" && read !== null && !Array.isArray(read) ? read : given
  } catch {
    return given
  }
}

export const SHELL_TOOL = "Bash"

export const POWERSHELL_TOOL = "PowerShell"

export const MONITOR_TOOL = "Monitor"

const SHELL_TOOLS: ReadonlyArray<string> = [SHELL_TOOL, POWERSHELL_TOOL, MONITOR_TOOL]

export const isShellTool = (toolName: string): boolean => SHELL_TOOLS.includes(toolName)

export const TERMINAL_SEND_TOOL = "TerminalSend"

export const TERMINAL_OPEN_TOOL = "TerminalOpen"

export const TERMINAL_CLOSE_TOOL = "TerminalClose"

export const TERMINAL_RESTART_TOOL = "TerminalRestart"

export const TERMINAL_COMMAND_TOOLS: ReadonlyArray<string> = [
  TERMINAL_SEND_TOOL,
  TERMINAL_OPEN_TOOL,
  TERMINAL_CLOSE_TOOL,
  TERMINAL_RESTART_TOOL,
]

export const isTerminalCommandTool = (toolName: string): boolean =>
  TERMINAL_COMMAND_TOOLS.includes(toolName)

export const isCommandTool = (toolName: string): boolean =>
  isShellTool(toolName) || isTerminalCommandTool(toolName)

export const PATCH_TOOL = "ApplyPatch"

export const MCP_REQUEST_TOOL = "McpRequest"

// Unknown tools and shell commands may change the checkout.
export const mayChangeFiles = (toolName: string) =>
  toolName !== "Read" &&
  toolName !== "Glob" &&
  toolName !== "Grep" &&
  !TODO_TOOLS.includes(toolName)

const EDIT_TOOLS: ReadonlyArray<string> = ["Edit", "Write", "NotebookEdit", PATCH_TOOL]

export const OUTSIDE_PATH = "outside"

export const outsidePathOf = (toolName: string, input: unknown): string | undefined => {
  if (!EDIT_TOOLS.includes(toolName) || typeof input !== "object" || input === null)
    return undefined
  const path = (input as Readonly<Record<string, unknown>>)[OUTSIDE_PATH]
  return typeof path === "string" ? path : undefined
}

export const toolMode = (toolName: string): ToolMode =>
  toolName === QUESTION_TOOL
    ? "confirm"
    : AUTO_TOOLS.includes(toolName)
      ? "auto"
      : EDIT_TOOLS.includes(toolName)
        ? "review"
        : "confirm"

export const Autonomy = Schema.Literals(["plan", "ask", "accept_edits", "auto"])
export type Autonomy = typeof Autonomy.Type

export const DEFAULT_AUTONOMY: Autonomy = "auto"

const STRICTNESS: Readonly<Record<Autonomy, number>> = {
  auto: 0,
  accept_edits: 1,
  ask: 2,
  plan: 3,
}

export const stricterAutonomy = (a: Autonomy, b: Autonomy): Autonomy =>
  STRICTNESS[a] >= STRICTNESS[b] ? a : b

export const asksBeforeChecks = (autonomy: Autonomy): boolean =>
  STRICTNESS[autonomy] >= STRICTNESS.ask

export const applyAutonomy = (autonomy: Autonomy, mode: ToolMode): ToolMode | "refuse" => {
  switch (autonomy) {
    case "plan":
      return mode === "review" ? "refuse" : mode
    case "ask":
      return mode
    case "accept_edits":
      return mode === "review" ? "auto" : mode
    case "auto":
      return "auto"
  }
}

export const parseMcpToolName = (
  toolName: string,
): { readonly server: string; readonly tool: string } | undefined => {
  if (!toolName.startsWith("mcp__")) return undefined
  const rest = toolName.slice("mcp__".length)
  const separator = rest.indexOf("__")
  if (separator <= 0) return undefined
  return { server: rest.slice(0, separator), tool: rest.slice(separator + 2) }
}

const PROTECTED_FOLDERS = new Set([
  ".git",
  ".claude",
  ".codex",
  ".kiro",
  ".gemini",
  ".agents",
  ".agent",
  "_agents",
  "_agent",
  ".vscode",
  ".idea",
  ".husky",
])

const PROTECTED_FILES = new Set([
  ".mcp.json",
  ".humanity.json",
  ".gitmodules",
  ".gitconfig",
  ".bashrc",
  ".bash_profile",
  ".zshrc",
  ".zprofile",
  ".zshenv",
  ".profile",
])

export const PROTECTED_PATHS: ReadonlyArray<string> = [
  ...[...PROTECTED_FOLDERS].map((folder) => `${folder}/`),
  ...PROTECTED_FILES,
]

const namesProtected = (relativePath: string): boolean => {
  const segments = relativePath
    .split(/[\\/]/)
    .filter((segment) => segment !== "")
    .map((segment) => segment.toLowerCase())
  const last = segments.at(-1)
  return (
    segments.some((segment) => PROTECTED_FOLDERS.has(segment)) ||
    (last !== undefined && PROTECTED_FILES.has(last))
  )
}

export const isProtectedPath = (relativePath: string): boolean =>
  namesProtected(relativePath) || namesProtected(windowsPath(relativePath))
