import { MemoryRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { MemoryService } from "../services/MemoryService.ts"
import { SessionService } from "../services/SessionService.ts"

export const MemoryHandlers = MemoryRpcs.toLayer(
  Effect.gen(function* () {
    const memory = yield* MemoryService
    const sessions = yield* SessionService
    return MemoryRpcs.of({
      "Memory.list": ({ projectId }) => memory.list(projectId),
      "Memory.save": ({ memory: draft, supersedes }) => memory.save(draft, supersedes),
      "Memory.change": ({ id, change }) => memory.change(id, change),
      "Memory.remove": ({ id }) => memory.remove(id),
      "Memory.selection": (options) => memory.selection(options),
      "Memory.exclude": ({ sessionId, memoryId, excluded }) =>
        Effect.andThen(sessions.get(sessionId), memory.exclude(sessionId, memoryId, excluded)),
      "Memory.deliveries": ({ sessionId }) => memory.deliveries(sessionId),
      "Memory.exportPreview": ({ projectId, path }) => memory.exportPreview(projectId, path),
      "Memory.export": (options) => memory.exportTo(options),
      "Memory.import": ({ projectId, path }) => memory.importFrom(projectId, path),
      "Memory.decisions": ({ projectId }) => memory.decisions(projectId),
      "Memory.saveDecision": ({ decision }) => memory.saveDecision(decision),
      "Memory.removeDecision": ({ id }) => memory.removeDecision(id),
    })
  }),
)
