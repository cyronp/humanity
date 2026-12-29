import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ActivityMap } from "../domain/ActivityMap.ts"
import { ArenaReview, ArenaReviewPreview, MAX_REVIEW_PROMPT } from "../domain/ArenaReview.ts"
import { Briefing } from "../domain/Briefing.ts"
import { UsageForecast } from "../domain/Forecast.ts"
import { LimitHandoff } from "../domain/LimitHandoff.ts"
import { ProjectId } from "../domain/Project.ts"
import { AgentProvider } from "../domain/Provider.ts"
import { ImportListing, ImportPreview } from "../domain/SessionImport.ts"
import { Session, SessionId } from "../domain/Session.ts"
import {
  AttachmentRejected,
  BudgetReached,
  CompareUnavailable,
  HandoffUnavailable,
  ImportUnavailable,
  ProjectNotFound,
  ProviderSwitchUnavailable,
  SessionEnded,
  SessionNotFound,
} from "../Errors.ts"

export const BriefingRpcs = RpcGroup.make(
  Rpc.make("Briefing.get", { success: Briefing }),
  Rpc.make("Briefing.acknowledge", { payload: { at: Schema.String }, success: Briefing }),
)

export const ActivityRpcs = RpcGroup.make(
  Rpc.make("Activity.map", {
    payload: { projectId: ProjectId },
    success: ActivityMap,
  }),
  Rpc.make("Activity.forecasts", { success: Schema.Array(UsageForecast) }),
)

export const ImportsRpcs = RpcGroup.make(
  Rpc.make("Imports.list", {
    payload: { projectId: ProjectId },
    success: ImportListing,
    error: ProjectNotFound,
  }),
  Rpc.make("Imports.preview", {
    payload: { projectId: ProjectId, candidateId: Schema.String },
    success: ImportPreview,
    error: Schema.Union([ProjectNotFound, ImportUnavailable]),
  }),
  Rpc.make("Imports.run", {
    payload: { projectId: ProjectId, candidateId: Schema.String },
    success: Session,
    error: Schema.Union([ProjectNotFound, ImportUnavailable]),
  }),
)

const destination = {
  provider: AgentProvider,
  model: Schema.NullOr(Schema.String),
  accountId: Schema.String,
}

export const HandoffRpcs = RpcGroup.make(
  Rpc.make("LimitHandoff.prepare", {
    payload: {
      sessionId: SessionId,
      destination: Schema.optional(Schema.Struct(destination)),
      excluded: Schema.optional(Schema.Array(Schema.Number)),
    },
    success: LimitHandoff,
    error: Schema.Union([SessionNotFound, HandoffUnavailable]),
  }),
  Rpc.make("LimitHandoff.confirm", {
    payload: {
      sessionId: SessionId,
      ...destination,
      message: Schema.NonEmptyString,
      excluded: Schema.Array(Schema.Number),
      retries: Schema.Array(Schema.String),
    },
    success: Session,
    error: Schema.Union([
      SessionNotFound,
      SessionEnded,
      HandoffUnavailable,
      ProviderSwitchUnavailable,
      AttachmentRejected,
      BudgetReached,
    ]),
  }),
)

const reviewer = {
  groupId: Schema.String,
  provider: AgentProvider,
  model: Schema.NullOr(Schema.String),
}

export const ArenaReviewRpcs = RpcGroup.make(
  Rpc.make("ArenaReview.preview", {
    payload: reviewer,
    success: ArenaReviewPreview,
    error: CompareUnavailable,
  }),
  Rpc.make("ArenaReview.request", {
    payload: {
      ...reviewer,
      prompt: Schema.NonEmptyString.check(Schema.isMaxLength(MAX_REVIEW_PROMPT)),
    },
    success: ArenaReview,
    error: CompareUnavailable,
  }),
  Rpc.make("ArenaReview.list", {
    payload: { groupId: Schema.String },
    success: Schema.Array(ArenaReview),
  }),
)
