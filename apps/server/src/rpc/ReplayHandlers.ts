import { CapturesRpcs, ReplayRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { CaptureService } from "../services/CaptureService.ts"
import { ReplayService } from "../services/ReplayService.ts"

export const ReplayHandlers = ReplayRpcs.toLayer(
  Effect.gen(function* () {
    const replay = yield* ReplayService
    return ReplayRpcs.of({
      "Replay.timeline": ({ sessionId, before, kinds }) =>
        replay.timeline(sessionId, { before, kinds }),
      "Replay.revisions": ({ sessionId }) => replay.revisions(sessionId),
      "Replay.compare": ({ sessionId, from, to }) => replay.compare(sessionId, from, to),
      "Replay.breaks": ({ sessionId }) => replay.breaks(sessionId),
      "Replay.investigate": ({ sessionId, suite }) => replay.investigate(sessionId, suite),
      "Replay.cancel": ({ investigationId }) => replay.cancel(investigationId),
    })
  }),
)

export const CapturesHandlers = CapturesRpcs.toLayer(
  Effect.gen(function* () {
    const captures = yield* CaptureService
    return CapturesRpcs.of({
      "Captures.evidence": ({ sessionId }) => captures.evidence(sessionId),
      "Captures.add": ({ sessionId, capture }) => captures.add(sessionId, capture),
      "Captures.image": ({ sessionId, captureId }) => captures.image(sessionId, captureId),
      "Captures.setMasks": ({ sessionId, pairId, masks }) =>
        captures.setMasks(sessionId, pairId, masks),
      "Captures.remove": ({ sessionId, captureId }) => captures.remove(sessionId, captureId),
      "Captures.saveFlow": ({ sessionId, ...flow }) => captures.saveFlow(sessionId, flow),
      "Captures.removeFlow": ({ sessionId, flowId }) => captures.removeFlow(sessionId, flowId),
      "Captures.recordResult": ({ sessionId, result }) => captures.recordResult(sessionId, result),
    })
  }),
)
