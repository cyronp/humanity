import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { AttachmentContent, AttachmentUpload } from "../domain/Attachment.ts"
import { RewindPreview } from "../domain/Checkpoint.ts"
import { FileDiff } from "../domain/Diff.ts"
import {
  ArenaApplyPreview,
  ArenaApplyResult,
  ArenaCombinePick,
  CompareRunRequest,
  GroupComparison,
} from "../domain/Compare.ts"
import { ChecksResult, ProofOfWork, RequirementChange } from "../domain/Checks.ts"
import { HandoffPreview } from "../domain/Handoff.ts"
import { MessageHit } from "../domain/Search.ts"
import { UsageReport } from "../domain/Usage.ts"
import { MAX_NOTES_LENGTH, SessionNotes, TimeSpent } from "../domain/TimeSpent.ts"
import { SidebarGroup, SidebarGroupName } from "../domain/SidebarGroup.ts"
import { Autonomy } from "../domain/Policy.ts"
import { BudgetStatus } from "../domain/Guardrails.ts"
import { ProjectId } from "../domain/Project.ts"
import { AgentProvider } from "../domain/Provider.ts"
import {
  GoalCommand,
  DeliveryStatus,
  AccountUsage,
  ReasoningEffort,
  Session,
  SessionId,
  ThreadTitle,
  SessionUsage,
} from "../domain/Session.ts"
import { BranchCommits, DiffScope, FileEntry, WorkingTreeDiff } from "../domain/Git.ts"
import { FileMentions } from "../domain/Mention.ts"
import { TerminalInfo } from "../domain/Terminal.ts"
import { ThreadTelemetry } from "../domain/Telemetry.ts"
import { SessionEvent, TranscriptPage } from "../domain/SessionEvent.ts"
import {
  AttachmentNotFound,
  BudgetReached,
  AttachmentRejected,
  BranchNotCheckedOut,
  ChecksUnavailable,
  CliOpenUnavailable,
  CompareUnavailable,
  ForkUnavailable,
  GitBranchExists,
  GitCommandFailed,
  GitInvalidBranchName,
  GitNotARepository,
  GitNotInstalled,
  GitRefNotFound,
  HandoffUnavailable,
  NothingToCommit,
  PlanUsageUnavailable,
  ProjectNotFound,
  QueueUnavailable,
  WritingUnavailable,
  FreshSessionUnavailable,
  ProviderSwitchUnavailable,
  RewindUnavailable,
  SecretsFound,
  SessionBusy,
  SessionEnded,
  SessionNotFound,
  ThreadFolderMissing,
  SidebarGroupNotFound,
  SidebarGroupTooDeep,
  TaskNotStopped,
  TurnChangesUnavailable,
} from "../Errors.ts"

export const SessionsRpcs = RpcGroup.make(
  Rpc.make("Sessions.goal", {
    payload: { sessionId: SessionId, command: GoalCommand },
    error: Schema.Union([SessionNotFound, SessionEnded, QueueUnavailable]),
  }),
  Rpc.make("Sessions.sideChat", {
    payload: { sessionId: SessionId, question: Schema.NonEmptyString },
    success: Session,
    error: Schema.Union([
      SessionNotFound,
      SessionEnded,
      ProjectNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
      GitBranchExists,
      GitInvalidBranchName,
      GitRefNotFound,
      AttachmentRejected,
    ]),
  }),
  Rpc.make("Sessions.accountLimits", {
    payload: { refresh: Schema.Boolean },
    success: Schema.Array(AccountUsage),
  }),
  Rpc.make("Sessions.watchAll", {
    success: Schema.Array(Session),
    stream: true,
  }),
  Rpc.make("Sessions.watchTelemetry", {
    success: Schema.Array(ThreadTelemetry),
    stream: true,
  }),
  Rpc.make("Sessions.get", {
    payload: { sessionId: SessionId },
    success: Session,
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.create", {
    payload: {
      projectId: ProjectId,
      title: Schema.optional(Schema.String),
      baseBranch: Schema.optional(Schema.String),
      prompt: Schema.optional(Schema.String),
      attachments: Schema.optional(Schema.Array(AttachmentUpload)),
      mentions: Schema.optional(FileMentions),
      provider: Schema.optional(AgentProvider),
      model: Schema.optional(Schema.String),
      effort: Schema.optional(ReasoningEffort),
      autonomy: Schema.optional(Autonomy),
      excludedMemories: Schema.optional(Schema.Array(Schema.String)),
    },
    success: Session,
    error: Schema.Union([
      ProjectNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
      GitBranchExists,
      GitInvalidBranchName,
      GitRefNotFound,
      AttachmentRejected,
    ]),
  }),
  Rpc.make("Sessions.setupWorktree", {
    payload: { sessionId: SessionId },
    success: Session,
    error: Schema.Union([
      SessionNotFound,
      SessionEnded,
      SessionBusy,
      ProjectNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
      GitBranchExists,
      GitInvalidBranchName,
      GitRefNotFound,
    ]),
  }),
  Rpc.make("Sessions.setAutonomy", {
    payload: { sessionId: SessionId, autonomy: Autonomy },
    success: Session,
    error: Schema.Union([SessionNotFound, SessionEnded]),
  }),
  Rpc.make("Sessions.setModel", {
    payload: { sessionId: SessionId, model: Schema.NullOr(Schema.String) },
    success: Session,
    error: Schema.Union([SessionNotFound, SessionEnded]),
  }),
  Rpc.make("Sessions.switchProvider", {
    payload: {
      sessionId: SessionId,
      provider: AgentProvider,
      model: Schema.NullOr(Schema.String),
      accountId: Schema.optional(Schema.String),
    },
    success: Session,
    error: Schema.Union([SessionNotFound, SessionEnded, ProviderSwitchUnavailable]),
  }),
  Rpc.make("Sessions.startFresh", {
    payload: { sessionId: SessionId },
    success: Session,
    error: Schema.Union([SessionNotFound, SessionEnded, FreshSessionUnavailable]),
  }),
  Rpc.make("Sessions.setPinned", {
    payload: { sessionId: SessionId, pinned: Schema.Boolean },
    success: Session,
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.setArchived", {
    payload: { sessionId: SessionId, archived: Schema.Boolean },
    success: Session,
    error: Schema.Union([SessionNotFound, ThreadFolderMissing]),
  }),
  Rpc.make("Sessions.rename", {
    payload: { sessionId: SessionId, title: ThreadTitle },
    success: Session,
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.setUnread", {
    payload: { sessionId: SessionId, unread: Schema.Boolean },
    success: Session,
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.sidebarGroups", {
    success: Schema.Array(SidebarGroup),
  }),
  Rpc.make("Sessions.addSidebarGroup", {
    payload: { name: SidebarGroupName, parentId: Schema.NullOr(Schema.String) },
    success: SidebarGroup,
    error: Schema.Union([SidebarGroupNotFound, SidebarGroupTooDeep]),
  }),
  Rpc.make("Sessions.renameSidebarGroup", {
    payload: { groupId: Schema.String, name: SidebarGroupName },
    success: SidebarGroup,
    error: SidebarGroupNotFound,
  }),
  Rpc.make("Sessions.removeSidebarGroup", {
    payload: { groupId: Schema.String },
    error: SidebarGroupNotFound,
  }),
  Rpc.make("Sessions.setSidebarGroup", {
    payload: { sessionId: SessionId, groupId: Schema.NullOr(Schema.String) },
    success: Session,
    error: Schema.Union([SessionNotFound, SidebarGroupNotFound]),
  }),
  Rpc.make("Sessions.notes", {
    payload: { sessionId: SessionId },
    success: SessionNotes,
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.setNotes", {
    payload: {
      sessionId: SessionId,
      text: Schema.String.check(Schema.isMaxLength(MAX_NOTES_LENGTH)),
    },
    success: SessionNotes,
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.timeSpent", {
    payload: { sessionId: SessionId },
    success: TimeSpent,
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.setEffort", {
    payload: { sessionId: SessionId, effort: Schema.NullOr(ReasoningEffort) },
    success: Session,
    error: Schema.Union([SessionNotFound, SessionEnded]),
  }),
  Rpc.make("Sessions.sendMessage", {
    success: DeliveryStatus,
    payload: {
      commandId: Schema.optional(Schema.String.check(Schema.isPattern(/^[0-9a-f-]{36}$/i))),
      sessionId: SessionId,
      text: Schema.NonEmptyString,
      attachments: Schema.optional(Schema.Array(AttachmentUpload)),
      mentions: Schema.optional(FileMentions),
      steer: Schema.optional(Schema.Boolean),
      stopFirst: Schema.optional(Schema.Boolean),
      sendAt: Schema.optional(Schema.String),
    },
    error: Schema.Union([SessionNotFound, SessionEnded, AttachmentRejected]),
  }),
  Rpc.make("Sessions.unqueue", {
    payload: { sessionId: SessionId, queuedId: Schema.String },
    success: Schema.Struct({
      text: Schema.String,
      attachments: Schema.Array(AttachmentUpload),
    }),
    error: Schema.Union([SessionNotFound, QueueUnavailable]),
  }),
  Rpc.make("Sessions.editQueued", {
    payload: {
      sessionId: SessionId,
      queuedId: Schema.String,
      original: Schema.String,
      text: Schema.NonEmptyString,
    },
    error: Schema.Union([SessionNotFound, QueueUnavailable]),
  }),
  Rpc.make("Sessions.reorderQueue", {
    payload: { sessionId: SessionId, queuedIds: Schema.Array(Schema.String) },
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.sendQueuedNow", {
    payload: { sessionId: SessionId, queuedId: Schema.String },
    error: Schema.Union([
      SessionNotFound,
      SessionEnded,
      QueueUnavailable,
      AttachmentRejected,
      BudgetReached,
    ]),
  }),
  Rpc.make("Sessions.attachment", {
    payload: { sessionId: SessionId, attachmentId: Schema.String },
    success: AttachmentContent,
    error: Schema.Union([SessionNotFound, AttachmentNotFound]),
  }),
  Rpc.make("Sessions.interrupt", {
    payload: { sessionId: SessionId },
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.dismissAgentComments", {
    payload: { sessionId: SessionId, ids: Schema.Array(Schema.String) },
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.stopTask", {
    payload: { sessionId: SessionId, taskId: Schema.String },
    error: Schema.Union([SessionNotFound, TaskNotStopped]),
  }),
  Rpc.make("Sessions.end", {
    payload: { sessionId: SessionId, removeWorktree: Schema.Boolean },
    success: Session,
    error: Schema.Union([SessionNotFound, GitNotInstalled, GitCommandFailed, GitNotARepository]),
  }),
  Rpc.make("Sessions.delete", {
    payload: { sessionId: SessionId, removeWorktree: Schema.Boolean },
    error: Schema.Union([SessionNotFound, GitNotInstalled, GitCommandFailed, GitNotARepository]),
  }),
  Rpc.make("Sessions.budget", {
    payload: { sessionId: SessionId },
    success: Schema.NullOr(BudgetStatus),
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.diff", {
    payload: {
      sessionId: SessionId,
      scope: Schema.optional(DiffScope),
      ignoreWhitespace: Schema.optional(Schema.Boolean),
      context: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 500 }))),
    },
    success: WorkingTreeDiff,
    error: Schema.Union([
      SessionNotFound,
      ProjectNotFound,
      TurnChangesUnavailable,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
    ]),
  }),
  Rpc.make("Sessions.searchFiles", {
    payload: {
      sessionId: SessionId,
      query: Schema.String,
      recent: Schema.optional(Schema.Array(Schema.String)),
    },
    success: Schema.Array(FileEntry),
    error: Schema.Union([SessionNotFound, GitNotARepository, GitNotInstalled, GitCommandFailed]),
  }),
  Rpc.make("Sessions.commitDiff", {
    payload: { sessionId: SessionId, sha: Schema.String },
    success: Schema.Array(FileDiff),
    error: Schema.Union([
      SessionNotFound,
      GitRefNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
    ]),
  }),
  Rpc.make("Sessions.commits", {
    payload: { sessionId: SessionId },
    success: BranchCommits,
    error: Schema.Union([
      SessionNotFound,
      ProjectNotFound,
      GitRefNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
    ]),
  }),
  Rpc.make("Sessions.commit", {
    payload: {
      sessionId: SessionId,
      message: Schema.NonEmptyString,
      paths: Schema.optional(Schema.Array(Schema.NonEmptyString)),
      allowSecrets: Schema.optional(Schema.Boolean),
    },
    success: Schema.String,
    error: Schema.Union([
      SessionNotFound,
      SessionBusy,
      NothingToCommit,
      SecretsFound,
      BranchNotCheckedOut,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
    ]),
  }),
  Rpc.make("Sessions.writeCommitMessage", {
    payload: {
      sessionId: SessionId,
      paths: Schema.optional(Schema.Array(Schema.NonEmptyString)),
    },
    success: Schema.String,
    error: Schema.Union([
      SessionNotFound,
      NothingToCommit,
      WritingUnavailable,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
    ]),
  }),
  Rpc.make("Sessions.refreshUsage", {
    payload: { sessionId: SessionId },
    success: SessionUsage,
    error: Schema.Union([SessionNotFound, PlanUsageUnavailable]),
  }),
  Rpc.make("Sessions.otherAccountsUsage", {
    payload: { sessionId: SessionId, refresh: Schema.Boolean },
    success: Schema.Array(AccountUsage),
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.latestReply", {
    payload: { sessionId: SessionId },
    success: Schema.NullOr(Schema.String),
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.earlierMessages", {
    payload: { sessionId: SessionId, before: Schema.String },
    success: TranscriptPage,
    error: SessionNotFound,
  }),

  Rpc.make("Sessions.rewindPreview", {
    payload: { sessionId: SessionId, messageId: Schema.String },
    success: RewindPreview,
    error: Schema.Union([SessionNotFound, RewindUnavailable]),
  }),
  Rpc.make("Sessions.rewind", {
    payload: {
      sessionId: SessionId,
      messageId: Schema.String,
      files: Schema.Boolean,
      conversation: Schema.Boolean,
    },
    success: Session,
    error: Schema.Union([SessionNotFound, SessionEnded, RewindUnavailable]),
  }),
  Rpc.make("Sessions.undoRewind", {
    payload: { sessionId: SessionId, messageId: Schema.String },
    error: Schema.Union([SessionNotFound, SessionEnded, RewindUnavailable]),
  }),
  Rpc.make("Sessions.fork", {
    payload: { sessionId: SessionId, messageId: Schema.optional(Schema.String) },
    success: Session,
    error: Schema.Union([
      SessionNotFound,
      ForkUnavailable,
      ProjectNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
      GitBranchExists,
      GitInvalidBranchName,
      GitRefNotFound,
    ]),
  }),
  Rpc.make("Sessions.search", {
    payload: {
      searchId: Schema.optional(Schema.String),
      query: Schema.String,
      projectIds: Schema.optional(Schema.Array(ProjectId)),
      limit: Schema.optional(Schema.Number),
    },
    success: Schema.Array(MessageHit),
  }),
  Rpc.make("Sessions.usageReport", {
    payload: {
      from: Schema.String,
      to: Schema.String,
      utcOffsetMinutes: Schema.Number,
      hourly: Schema.optional(Schema.Boolean),
      provider: Schema.optional(AgentProvider),
    },
    success: UsageReport,
  }),
  Rpc.make("Sessions.createGroup", {
    payload: {
      projectId: ProjectId,
      prompt: Schema.NonEmptyString,
      title: Schema.optional(Schema.String),
      baseBranch: Schema.optional(Schema.String),
      attachments: Schema.optional(Schema.Array(AttachmentUpload)),
      mentions: Schema.optional(FileMentions),
      autonomy: Schema.optional(Autonomy),
      excludedMemories: Schema.optional(Schema.Array(Schema.String)),
      runs: Schema.Array(CompareRunRequest),
    },
    success: Schema.Array(Session),
    error: Schema.Union([
      CompareUnavailable,
      ProjectNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
      GitBranchExists,
      GitInvalidBranchName,
      GitRefNotFound,
      AttachmentRejected,
    ]),
  }),
  Rpc.make("Sessions.compareGroup", {
    payload: { groupId: Schema.String },
    success: GroupComparison,
    error: CompareUnavailable,
  }),
  Rpc.make("Sessions.verifyArena", {
    payload: {
      groupId: Schema.String,
      sessionId: Schema.optional(SessionId),
    },
    success: GroupComparison,
    error: CompareUnavailable,
  }),
  Rpc.make("Sessions.keepArenaRun", {
    payload: {
      groupId: Schema.String,
      sessionId: SessionId,
      endOthers: Schema.Boolean,
      removeWorktrees: Schema.Boolean,
    },
    success: GroupComparison,
    error: Schema.Union([
      CompareUnavailable,
      SessionNotFound,
      GitNotInstalled,
      GitCommandFailed,
      GitNotARepository,
    ]),
  }),
  Rpc.make("Sessions.previewArenaApply", {
    payload: { groupId: Schema.String, sessionId: SessionId },
    success: ArenaApplyPreview,
    error: Schema.Union([CompareUnavailable, SessionNotFound]),
  }),
  Rpc.make("Sessions.applyArenaRun", {
    payload: {
      groupId: Schema.String,
      sessionId: SessionId,
      createRecoveryPoint: Schema.Boolean,
    },
    success: ArenaApplyResult,
    error: Schema.Union([CompareUnavailable, SessionNotFound]),
  }),
  Rpc.make("Sessions.combineArenaRuns", {
    payload: {
      groupId: Schema.String,
      picks: Schema.Array(ArenaCombinePick),
    },
    success: Session,
    error: Schema.Union([
      CompareUnavailable,
      ProjectNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
      GitBranchExists,
      GitInvalidBranchName,
      GitRefNotFound,
    ]),
  }),
  Rpc.make("Sessions.handoffPreview", {
    payload: { sessionId: SessionId },
    success: Schema.NullOr(HandoffPreview),
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.trimHandoff", {
    payload: { sessionId: SessionId, excluded: Schema.Array(Schema.Number) },
    success: HandoffPreview,
    error: Schema.Union([SessionNotFound, HandoffUnavailable]),
  }),
  Rpc.make("Sessions.handToCli", {
    payload: { sessionId: SessionId },
    success: TerminalInfo,
    error: Schema.Union([SessionNotFound, SessionEnded, CliOpenUnavailable]),
  }),
  Rpc.make("Sessions.syncFromCli", {
    payload: { sessionId: SessionId },
    success: Schema.Number,
    error: Schema.Union([SessionNotFound, CliOpenUnavailable]),
  }),
  Rpc.make("Sessions.takeBackFromCli", {
    payload: { sessionId: SessionId },
    success: Session,
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.changeRequirement", {
    payload: { sessionId: SessionId, change: RequirementChange },
    success: Schema.Void,
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.proofOfWork", {
    payload: { sessionId: SessionId },
    success: ProofOfWork,
    error: SessionNotFound,
  }),
  Rpc.make("Sessions.runChecks", {
    payload: {
      sessionId: SessionId,
      suite: Schema.NullOr(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
    },
    success: Schema.Array(ChecksResult),
    error: Schema.Union([SessionNotFound, SessionEnded, ChecksUnavailable]),
  }),
  Rpc.make("Sessions.toolOutput", {
    payload: { sessionId: SessionId, toolUseId: Schema.optional(Schema.String) },
    success: Schema.Array(
      Schema.TaggedStruct("ToolOutputDelta", { toolUseId: Schema.String, text: Schema.String }),
    ),
    stream: true,
  }),
  Rpc.make("Sessions.subscribe", {
    payload: { sessionId: SessionId },
    success: SessionEvent,
    error: SessionNotFound,
    stream: true,
  }),
)
