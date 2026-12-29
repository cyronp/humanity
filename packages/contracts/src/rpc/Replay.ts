import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  BreakReport,
  Investigation,
  ReplayKind,
  ReplayPage,
  ReplayRevision,
  RevisionComparison,
} from "../domain/Replay.ts"
import { SessionId } from "../domain/Session.ts"
import { ReplayUnavailable, SessionNotFound } from "../Errors.ts"

export const ReplayRpcs = RpcGroup.make(
  Rpc.make("Replay.timeline", {
    payload: {
      sessionId: SessionId,
      before: Schema.optional(Schema.String),
      kinds: Schema.optional(Schema.Array(ReplayKind)),
    },
    success: ReplayPage,
    error: SessionNotFound,
  }),
  Rpc.make("Replay.revisions", {
    payload: { sessionId: SessionId },
    success: Schema.Array(ReplayRevision),
    error: SessionNotFound,
  }),
  Rpc.make("Replay.compare", {
    payload: { sessionId: SessionId, from: Schema.String, to: Schema.String },
    success: RevisionComparison,
    error: Schema.Union([SessionNotFound, ReplayUnavailable]),
  }),
  Rpc.make("Replay.breaks", {
    payload: { sessionId: SessionId },
    success: Schema.Array(BreakReport),
    error: SessionNotFound,
  }),
  Rpc.make("Replay.investigate", {
    payload: { sessionId: SessionId, suite: Schema.String },
    success: Investigation,
    error: Schema.Union([SessionNotFound, ReplayUnavailable]),
  }),
  Rpc.make("Replay.cancel", {
    payload: { investigationId: Schema.String },
    success: Investigation,
    error: ReplayUnavailable,
  }),
)
