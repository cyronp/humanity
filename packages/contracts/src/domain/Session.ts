import { ChecksResult, ChecksTrigger } from "./Checks.ts"
import { Schema } from "effect"
import { Attachment } from "./Attachment.ts"
import { RewindUndo } from "./Checkpoint.ts"
import { FileMentions } from "./Mention.ts"
import { Autonomy, DEFAULT_AUTONOMY } from "./Policy.ts"
import { ThreadPreset } from "./Preset.ts"
import { ProjectId } from "./Project.ts"
import { AgentProvider } from "./Provider.ts"

export const SessionId = Schema.String.pipe(Schema.brand("SessionId"))
export type SessionId = typeof SessionId.Type

export const SessionStatus = Schema.Literals([
  "idle",
  "running",
  "waiting_for_human",
  "interrupted",
  "error",
  "ended",
])
export type SessionStatus = typeof SessionStatus.Type

export const SessionOrigin = Schema.Literals(["humanity", "claude-code"])
export type SessionOrigin = typeof SessionOrigin.Type

export const SessionRelation = Schema.Literals(["opened", "forked", "side"])
export type SessionRelation = typeof SessionRelation.Type

export const ReasoningEffort = Schema.Literals(["low", "medium", "high", "xhigh", "max"])
export type ReasoningEffort = typeof ReasoningEffort.Type

export const isReasoningEffort = Schema.is(ReasoningEffort)

export const ModelEfforts = Schema.optional(Schema.Array(ReasoningEffort))

export const GoalStatus = Schema.Literals(["running", "waiting", "paused", "completed", "limit"])
export type GoalStatus = typeof GoalStatus.Type

export const goalGoesOn = (status: GoalStatus | null | undefined): boolean =>
  status === "running" || status === "waiting"

const GOAL_SIGNAL_LINE = /^[\s*_`>#-]*GOAL_[A-Z]*[\s*_`.!]*$/

export const withoutGoalSignal = (text: string): string => {
  let end = text.length
  while (end > 0) {
    const prev = text.lastIndexOf("\n", end - 1)
    const lineStart = prev + 1
    const line = text.slice(lineStart, end)
    if (line.trim() === "") {
      end = prev === -1 ? 0 : prev
      continue
    }
    if (GOAL_SIGNAL_LINE.test(line)) {
      if (prev === -1) return ""
      let cut = prev
      while (cut > 0) {
        const before = text.lastIndexOf("\n", cut - 1)
        const prevLine = text.slice(before + 1, cut)
        if (prevLine.trim() !== "") break
        cut = before === -1 ? 0 : before
      }
      return text.slice(0, cut)
    }
    return text
  }
  return text
}

export const RESTART_NOTICE =
  "The Humanity daemon restarted while the agent was working. Send a message to resume."

export const RESUME_MESSAGE = "Go on from where you stopped."

export const Session = Schema.Struct({
  id: SessionId,
  projectId: ProjectId,
  provider: AgentProvider,
  sdkSessionId: Schema.NullOr(Schema.String),
  title: Schema.String,
  branch: Schema.String,
  worktreePath: Schema.String,
  inWorktree: Schema.Boolean,
  model: Schema.NullOr(Schema.String),
  effort: Schema.NullOr(ReasoningEffort),
  accountId: Schema.optional(Schema.NullOr(Schema.String)),
  autonomy: Autonomy,
  afterPlan: Schema.optional(Schema.NullOr(Autonomy)),
  status: SessionStatus,
  origin: SessionOrigin,
  parentId: Schema.optional(Schema.NullOr(SessionId)),
  relation: Schema.optional(Schema.NullOr(SessionRelation)),
  forkedAtMessageId: Schema.optional(Schema.NullOr(Schema.String)),
  groupId: Schema.optional(Schema.NullOr(Schema.String)),
  pinnedAt: Schema.optional(Schema.NullOr(Schema.String)),
  archivedAt: Schema.optional(Schema.NullOr(Schema.String)),
  sidebarGroupId: Schema.optional(Schema.NullOr(Schema.String)),
  unreadAt: Schema.optional(Schema.NullOr(Schema.String)),
  cliSince: Schema.optional(Schema.NullOr(Schema.String)),
  preset: Schema.optional(Schema.NullOr(ThreadPreset)),
  goal: Schema.optional(Schema.NullOr(GoalStatus)),
  startsAfter: Schema.optional(
    Schema.Struct({ queuedId: Schema.String, threads: Schema.Array(Schema.String) }),
  ),
  createdAt: Schema.String,
  updatedAt: Schema.String,
})
export type Session = typeof Session.Type

export const startingAutonomy = ({
  autonomy,
  afterPlan,
}: Pick<Session, "autonomy" | "afterPlan">): Autonomy =>
  autonomy === "plan" ? (afterPlan ?? DEFAULT_AUTONOMY) : autonomy

export const MAX_THREAD_TITLE = 200

export const ThreadTitle = Schema.String.check(
  Schema.isPattern(new RegExp(`^(?=.*\\S)[^\\n\\r]{1,${MAX_THREAD_TITLE}}$`)),
)

export const acceptsMessages = (session: Session): boolean =>
  session.status !== "ended" || (session.origin === "claude-code" && !session.inWorktree)

export const ContextUsage = Schema.Struct({
  usedTokens: Schema.Number,
  maxTokens: Schema.Number,
})
export type ContextUsage = typeof ContextUsage.Type

export const GoalSpec = Schema.Struct({
  objective: Schema.NonEmptyString.check(Schema.isMaxLength(6000)),
  maxTurns: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 })),
  delegate: Schema.Boolean,
  checks: Schema.Boolean,
})
export const GoalCommand = Schema.Union([
  Schema.TaggedStruct("start", { spec: GoalSpec }),
  Schema.TaggedStruct("pause", {}),
  Schema.TaggedStruct("resume", {}),
  Schema.TaggedStruct("clear", {}),
])
export type GoalCommand = typeof GoalCommand.Type
export const ThreadGoal = Schema.Struct({
  spec: GoalSpec,
  turns: Schema.Int,
  status: GoalStatus,
})
export type ThreadGoal = typeof ThreadGoal.Type

export const DeliveryStatus = Schema.Literals([
  "sent",
  "submitted",
  "accepted",
  "providerQueued",
  "queued",
  "scheduled",
  "budget",
  "uncertain",
])
export type DeliveryStatus = typeof DeliveryStatus.Type

export const AgentCapabilities = Schema.Struct({
  steering: Schema.Literals(["native", "inbox", "concurrent", "none"]),
  stopTask: Schema.Boolean,
  pdf: Schema.Boolean,
  nativeFork: Schema.Boolean,
  reportsCost: Schema.Boolean,
})
export type AgentCapabilities = typeof AgentCapabilities.Type

export const PlanWindow = Schema.Struct({
  utilization: Schema.Number,
  resetsAt: Schema.NullOr(Schema.String),
})
export type PlanWindow = typeof PlanWindow.Type

export const PlanUsage = Schema.Struct({
  fiveHour: Schema.NullOr(PlanWindow),
  sevenDay: Schema.NullOr(PlanWindow),
  models: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      utilization: Schema.Number,
      resetsAt: Schema.NullOr(Schema.String),
    }),
  ),
})
export type PlanUsage = typeof PlanUsage.Type

export const AccountUsage = Schema.Struct({
  provider: AgentProvider,
  accountId: Schema.String,
  name: Schema.String,
  plan: Schema.NullOr(PlanUsage),
  unavailable: Schema.NullOr(Schema.String),
})
export type AccountUsage = typeof AccountUsage.Type

export const SessionUsage = Schema.Struct({
  context: Schema.NullOr(ContextUsage),
  plan: Schema.NullOr(PlanUsage),
})
export type SessionUsage = typeof SessionUsage.Type

export const NO_USAGE: SessionUsage = { context: null, plan: null }

export const TextBlock = Schema.TaggedStruct("text", { text: Schema.String })
export const ThinkingBlock = Schema.TaggedStruct("thinking", { text: Schema.String })
export const ToolUseBlock = Schema.TaggedStruct("tool_use", {
  toolUseId: Schema.String,
  toolName: Schema.String,
  input: Schema.Unknown,
})
export const AssistantBlock = Schema.Union([TextBlock, ThinkingBlock, ToolUseBlock])
export type AssistantBlock = typeof AssistantBlock.Type

export const ToolResult = Schema.Struct({
  toolUseId: Schema.String,
  content: Schema.String,
  isError: Schema.Boolean,
})
export type ToolResult = typeof ToolResult.Type

export const UsageSummary = Schema.Struct({
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cacheReadTokens: Schema.Number,
  cacheCreationTokens: Schema.Number,
})
export type UsageSummary = typeof UsageSummary.Type

/** What the threads an agent opened reported to it, sent with a message or as one of its own. */
export const ThreadReports = Schema.Struct({
  threads: Schema.Array(Schema.Struct({ id: Schema.String, finished: Schema.Boolean })),
  alone: Schema.Boolean,
})
export type ThreadReports = typeof ThreadReports.Type

export const MessageContent = Schema.Union([
  Schema.TaggedStruct("user", {
    text: Schema.String,
    attachments: Schema.optional(Schema.Array(Attachment)),
    mentions: Schema.optional(FileMentions),
    fromCli: Schema.optional(Schema.Boolean),
    reports: Schema.optional(ThreadReports),
    /** Sent by Humanity itself, to go on with what a restart cut off. */
    resumed: Schema.optional(Schema.Boolean),
  }),
  Schema.TaggedStruct("assistant", {
    blocks: Schema.Array(AssistantBlock),
    parentToolUseId: Schema.NullOr(Schema.String),
  }),
  Schema.TaggedStruct("tool_results", {
    results: Schema.Array(ToolResult),
    parentToolUseId: Schema.NullOr(Schema.String),
  }),
  Schema.TaggedStruct("result", {
    subtype: Schema.String,
    isError: Schema.Boolean,
    text: Schema.NullOr(Schema.String),
    durationMs: Schema.Number,
    numTurns: Schema.Number,
    costUsd: Schema.Number,
    usage: UsageSummary,
  }),
  Schema.TaggedStruct("system_init", {
    model: Schema.String,
    tools: Schema.Array(Schema.String),
    skills: Schema.Array(Schema.String),
    mcpServers: Schema.Array(Schema.Struct({ name: Schema.String, status: Schema.String })),
  }),
  Schema.TaggedStruct("notice", {
    level: Schema.Literals(["info", "warning", "error"]),
    text: Schema.String,
    forkedFrom: Schema.optional(SessionId),
  }),
  Schema.TaggedStruct("provider_switch", {
    from: AgentProvider,
    to: AgentProvider,
    fromModel: Schema.optional(Schema.NullOr(Schema.String)),
    model: Schema.NullOr(Schema.String),
    fromAccount: Schema.optional(Schema.String),
    account: Schema.optional(Schema.String),
    resumed: Schema.Boolean,
    included: Schema.Number,
    omitted: Schema.Number,
    cut: Schema.optional(Schema.Number),
    tokens: Schema.optional(Schema.Number),
    fresh: Schema.optional(Schema.Boolean),
  }),
  Schema.TaggedStruct("rewind", {
    conversation: Schema.Boolean,
    restored: Schema.Number,
    undo: RewindUndo,
    message: Schema.String,
  }),
  Schema.TaggedStruct("checks", {
    trigger: ChecksTrigger,
    results: Schema.Array(ChecksResult),
  }),
  Schema.TaggedStruct("cli_handoff", {
    provider: AgentProvider,
    back: Schema.Boolean,
    turns: Schema.optional(Schema.Number),
  }),
  Schema.TaggedStruct("other", { type: Schema.String, subtype: Schema.NullOr(Schema.String) }),
])
export type MessageContent = typeof MessageContent.Type
export type UserContent = Extract<MessageContent, { _tag: "user" }>

// Before reports were kept as such, each was stored as a message of the human's.
const OLD_REPORT = /^\[Humanity\] Delegated thread (\S+) update:/

export const reportsIn = (content: UserContent): ThreadReports | undefined => {
  if (content.reports !== undefined) return content.reports
  const thread = OLD_REPORT.exec(content.text)?.[1]
  return thread === undefined
    ? undefined
    : {
        threads: [{ id: thread, finished: content.text.includes("It finished its turn.") }],
        alone: true,
      }
}

export const isFromHuman = (content: UserContent): boolean =>
  content.resumed !== true && reportsIn(content)?.alone !== true

export const QueuedMessage = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  attachments: Schema.Array(Schema.String),
  createdAt: Schema.String,
  sendAt: Schema.optional(Schema.String),
  after: Schema.optional(Schema.Array(Schema.String)),
})
export type QueuedMessage = typeof QueuedMessage.Type

export const ChatMessage = Schema.Struct({
  id: Schema.String,
  sessionId: SessionId,
  content: MessageContent,
  createdAt: Schema.String,
})
export type ChatMessage = typeof ChatMessage.Type

export const ToolCallStatus = Schema.Literals(["running", "succeeded", "failed", "denied"])
export type ToolCallStatus = typeof ToolCallStatus.Type

export const ToolCall = Schema.Struct({
  id: Schema.String,
  sessionId: SessionId,
  toolUseId: Schema.String,
  toolName: Schema.String,
  input: Schema.Unknown,
  output: Schema.NullOr(ToolResult),
  structuredOutput: Schema.optional(Schema.Unknown),
  parentToolUseId: Schema.optional(Schema.NullOr(Schema.String)),
  status: ToolCallStatus,
  startedAt: Schema.String,
  finishedAt: Schema.NullOr(Schema.String),
})
export type ToolCall = typeof ToolCall.Type
