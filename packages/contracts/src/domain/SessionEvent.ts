import { Schema } from "effect"
import { AgentCommand } from "./AgentCommand.ts"
import { AgentComment } from "./AgentComment.ts"
import { Approval, TranscriptApproval } from "./Approval.ts"
import { TurnChanges } from "./Checkpoint.ts"
import { RunningTask } from "./RunningTask.ts"
import {
  ThreadGoal,
  AgentCapabilities,
  ChatMessage,
  QueuedMessage,
  Session,
  SessionStatus,
  SessionUsage,
  ToolCall,
} from "./Session.ts"
import { TodoList } from "./Todo.ts"

export const TRANSCRIPT_PAGE_SIZE = 200

export const TranscriptPage = Schema.Struct({
  messages: Schema.Array(ChatMessage),
  toolCalls: Schema.Array(ToolCall),
  hasEarlier: Schema.Boolean,
})
export type TranscriptPage = typeof TranscriptPage.Type

export const SessionEvent = Schema.Union([
  Schema.TaggedStruct("Snapshot", {
    draft: Schema.optional(Schema.String),
    thinkingDraft: Schema.optional(Schema.String),
    goal: Schema.optional(Schema.NullOr(ThreadGoal)),
    capabilities: Schema.optional(AgentCapabilities),
    session: Session,
    messages: Schema.Array(ChatMessage),
    toolCalls: Schema.Array(ToolCall),
    hasEarlier: Schema.Boolean,
    approvals: Schema.Array(TranscriptApproval),
    usage: SessionUsage,
    turnChanges: Schema.Array(TurnChanges),
    queued: Schema.Array(QueuedMessage),
    todos: Schema.NullOr(TodoList),
    tasks: Schema.Array(RunningTask),
    agentComments: Schema.Array(AgentComment),
    suggestion: Schema.NullOr(Schema.String),
    commands: Schema.optional(Schema.Array(AgentCommand)),
  }),
  Schema.TaggedStruct("QueueChanged", { queued: Schema.Array(QueuedMessage) }),
  Schema.TaggedStruct("TodosChanged", { todos: Schema.NullOr(TodoList) }),
  Schema.TaggedStruct("TasksChanged", { tasks: Schema.Array(RunningTask) }),
  Schema.TaggedStruct("AgentCommentsChanged", { comments: Schema.Array(AgentComment) }),
  Schema.TaggedStruct("CommandsChanged", { commands: Schema.Array(AgentCommand) }),
  Schema.TaggedStruct("SuggestionChanged", { suggestion: Schema.NullOr(Schema.String) }),
  Schema.TaggedStruct("TurnChangesRecorded", { changes: TurnChanges }),
  Schema.TaggedStruct("UsageUpdated", { usage: SessionUsage }),
  Schema.TaggedStruct("SessionStatusChanged", {
    capabilities: Schema.optional(AgentCapabilities),
    status: SessionStatus,
    error: Schema.NullOr(Schema.String),
  }),
  Schema.TaggedStruct("GoalChanged", { goal: Schema.NullOr(ThreadGoal) }),
  Schema.TaggedStruct("SessionUpdated", { session: Session }),
  Schema.TaggedStruct("AgentMessage", { message: ChatMessage }),
  Schema.TaggedStruct("MessageRemoved", { messageId: Schema.String }),
  Schema.TaggedStruct("MessageUpdated", { message: ChatMessage }),
  Schema.TaggedStruct("TextDelta", { text: Schema.String }),
  Schema.TaggedStruct("ThinkingDelta", { text: Schema.String }),
  Schema.TaggedStruct("ToolOutputDelta", { toolUseId: Schema.String, text: Schema.String }),
  Schema.TaggedStruct("ToolCallStarted", { toolCall: ToolCall }),
  Schema.TaggedStruct("ToolCallFinished", { toolCall: ToolCall }),
  Schema.TaggedStruct("ApprovalRequested", { approval: Approval }),
  Schema.TaggedStruct("ApprovalResolved", { approval: TranscriptApproval }),
  Schema.TaggedStruct("SkillLoaded", {
    toolUseId: Schema.String,
    skill: Schema.String,
    at: Schema.String,
  }),
])
export type SessionEvent = typeof SessionEvent.Type
