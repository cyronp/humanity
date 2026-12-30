import { SecretFinding } from "./Secrets.ts"
import { Schema } from "effect"
import { Hunk } from "./Diff.ts"
import { QuestionAnswers } from "./Question.ts"
import { SessionId } from "./Session.ts"

export const ChangeId = Schema.String.pipe(Schema.brand("ChangeId"))
export type ChangeId = typeof ChangeId.Type

export const ConfirmationId = Schema.String.pipe(Schema.brand("ConfirmationId"))
export type ConfirmationId = typeof ConfirmationId.Type

export const ProposedChangeStatus = Schema.Literals([
  "pending",
  "applied",
  "partially_applied",
  "rejected",
  "expired",
])
export type ProposedChangeStatus = typeof ProposedChangeStatus.Type

const changeFields = {
  id: ChangeId,
  sessionId: SessionId,
  toolUseId: Schema.String,
  toolName: Schema.String,
  filePath: Schema.String,
  kind: Schema.Literals(["create", "modify"]),
  comment: Schema.optional(Schema.String),
  createdAt: Schema.String,
  decidedAt: Schema.optional(Schema.String),
}
export const ChangeSummary = Schema.Struct({
  ...changeFields,
  status: Schema.Literals(["applied", "partially_applied", "rejected", "expired"]),
  added: Schema.Int,
  removed: Schema.Int,
})
export type ChangeSummary = typeof ChangeSummary.Type

export const ProposedChange = Schema.Struct({
  ...changeFields,
  originalContent: Schema.String,
  proposedContent: Schema.String,
  hunks: Schema.Array(Hunk),
  status: ProposedChangeStatus,
})
export type ProposedChange = typeof ProposedChange.Type

export const ConfirmationStatus = Schema.Literals(["pending", "allowed", "denied", "expired"])
export type ConfirmationStatus = typeof ConfirmationStatus.Type

export const PendingConfirmation = Schema.Struct({
  id: ConfirmationId,
  sessionId: SessionId,
  toolUseId: Schema.String,
  toolName: Schema.String,
  input: Schema.Unknown,
  status: ConfirmationStatus,
  comment: Schema.optional(Schema.String),
  answers: Schema.optional(QuestionAnswers),
  secrets: Schema.optional(Schema.Array(SecretFinding)),
  createdAt: Schema.String,
  decidedAt: Schema.optional(Schema.String),
})
export type PendingConfirmation = typeof PendingConfirmation.Type

export const Approval = Schema.Union([
  Schema.TaggedStruct("change", { change: ProposedChange }),
  Schema.TaggedStruct("confirmation", { confirmation: PendingConfirmation }),
])
export type Approval = typeof Approval.Type

export const TranscriptApproval = Schema.Union([
  Approval,
  Schema.TaggedStruct("change", { change: ChangeSummary }),
])
export type TranscriptApproval = typeof TranscriptApproval.Type

export const ApprovalDecision = Schema.Literals(["allow", "deny"])
export type ApprovalDecision = typeof ApprovalDecision.Type

export const isPendingApproval = (approval: TranscriptApproval): boolean =>
  approval._tag === "change"
    ? approval.change.status === "pending"
    : approval.confirmation.status === "pending"

export const approvalKey = (approval: TranscriptApproval): string =>
  approval._tag === "change" ? approval.change.id : approval.confirmation.id
