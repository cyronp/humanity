import { Schema } from "effect"
import { AgentProvider } from "./Provider.ts"
import { SessionId, SessionStatus } from "./Session.ts"

export const MAX_REVIEW_PROMPT = 200_000

/** What a reviewer would get, before anyone gets it. */
export const ArenaReviewPreview = Schema.Struct({
  provider: AgentProvider,
  model: Schema.NullOr(Schema.String),
  accountName: Schema.String,
  prompt: Schema.String,
  tokens: Schema.Number,
  included: Schema.Array(Schema.String),
  omitted: Schema.Array(Schema.String),
})
export type ArenaReviewPreview = typeof ArenaReviewPreview.Type

/** An opinion on the runs. It never changes what the checks said. */
export const ArenaReview = Schema.Struct({
  id: Schema.String,
  groupId: Schema.String,
  sessionId: Schema.NullOr(SessionId),
  status: Schema.NullOr(SessionStatus),
  provider: AgentProvider,
  model: Schema.NullOr(Schema.String),
  opinion: Schema.NullOr(Schema.String),
  /** A run changed after the review was asked for. */
  outdated: Schema.Boolean,
  createdAt: Schema.String,
})
export type ArenaReview = typeof ArenaReview.Type
