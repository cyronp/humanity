import { MemoryRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { MemoryService } from "../services/MemoryService.ts"

export const MemoryHandlers = MemoryRpcs.toLayer(
  Effect.gen(function* () {
    const memory = yield* MemoryService
    return MemoryRpcs.of({ "Memory.export": () => memory.exportAll })
  }),
)
