import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  Approval,
  ApprovalDecision,
  ChangeId,
  ConfirmationId,
  PendingConfirmation,
  ProposedChange,
} from "../domain/Approval.ts"
import { DecisionQuery, DecisionRecord } from "../domain/Decision.ts"
import { Autonomy } from "../domain/Policy.ts"
import { QuestionAnswers } from "../domain/Question.ts"
import { SessionId } from "../domain/Session.ts"
import { ApprovalAlreadyDecided, ApprovalNotFound, SessionNotFound } from "../Errors.ts"

export const ApprovalsRpcs = RpcGroup.make(
  Rpc.make("Approvals.listPending", {
    payload: { sessionId: SessionId },
    success: Schema.Array(Approval),
    error: SessionNotFound,
  }),
  Rpc.make("Approvals.change", {
    payload: { changeId: ChangeId },
    success: ProposedChange,
    error: ApprovalNotFound,
  }),
  Rpc.make("Approvals.decideChange", {
    payload: {
      changeId: ChangeId,
      decision: ApprovalDecision,
      comment: Schema.optional(Schema.String),
      allowForSession: Schema.optional(Schema.Boolean),
    },
    success: ProposedChange,
    error: Schema.Union([ApprovalNotFound, ApprovalAlreadyDecided]),
  }),
  Rpc.make("Approvals.decideConfirmation", {
    payload: {
      confirmationId: ConfirmationId,
      decision: ApprovalDecision,
      comment: Schema.optional(Schema.String),
      allowForSession: Schema.optional(Schema.Boolean),
      answers: Schema.optional(QuestionAnswers),
      startIn: Schema.optional(Autonomy),
    },
    success: PendingConfirmation,
    error: Schema.Union([ApprovalNotFound, ApprovalAlreadyDecided]),
  }),
  Rpc.make("Approvals.watchPending", {
    success: Schema.Array(Approval),
    stream: true,
  }),
  Rpc.make("Approvals.history", {
    payload: DecisionQuery,
    success: Schema.Array(DecisionRecord),
  }),
)
