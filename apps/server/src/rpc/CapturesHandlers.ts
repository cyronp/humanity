import { CapturesRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { CaptureService } from "../services/CaptureService.ts"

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
