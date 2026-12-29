import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  Capture,
  CaptureDraft,
  CaptureRect,
  FlowResult,
  FlowResultDraft,
  MAX_CAPTURE_MASKS,
  MAX_FLOW_STEPS,
  VisualEvidence,
  VisualFlow,
  VisualStep,
} from "../domain/Capture.ts"
import { SessionId } from "../domain/Session.ts"
import { CaptureUnavailable, SessionNotFound } from "../Errors.ts"

const failure = Schema.Union([SessionNotFound, CaptureUnavailable])

export const CapturesRpcs = RpcGroup.make(
  Rpc.make("Captures.evidence", {
    payload: { sessionId: SessionId },
    success: VisualEvidence,
    error: SessionNotFound,
  }),
  Rpc.make("Captures.add", {
    payload: { sessionId: SessionId, capture: CaptureDraft },
    success: Capture,
    error: failure,
  }),
  Rpc.make("Captures.image", {
    payload: { sessionId: SessionId, captureId: Schema.String },
    success: Schema.String,
    error: failure,
  }),
  Rpc.make("Captures.setMasks", {
    payload: {
      sessionId: SessionId,
      pairId: Schema.String,
      masks: Schema.Array(CaptureRect).check(Schema.isMaxLength(MAX_CAPTURE_MASKS)),
    },
    error: SessionNotFound,
  }),
  Rpc.make("Captures.remove", {
    payload: { sessionId: SessionId, captureId: Schema.String },
    error: SessionNotFound,
  }),
  Rpc.make("Captures.saveFlow", {
    payload: {
      sessionId: SessionId,
      id: Schema.optional(Schema.String),
      name: Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(120)),
      steps: Schema.Array(VisualStep).check(Schema.isMaxLength(MAX_FLOW_STEPS)),
    },
    success: VisualFlow,
    error: failure,
  }),
  Rpc.make("Captures.removeFlow", {
    payload: { sessionId: SessionId, flowId: Schema.String },
    error: SessionNotFound,
  }),
  Rpc.make("Captures.recordResult", {
    payload: { sessionId: SessionId, result: FlowResultDraft },
    success: FlowResult,
    error: failure,
  }),
)
