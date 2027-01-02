import { PresetsRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { PresetService } from "../services/PresetService.ts"

export const PresetsHandlers = PresetsRpcs.toLayer(
  Effect.gen(function* () {
    const presets = yield* PresetService
    return PresetsRpcs.of({
      "Presets.list": () => presets.list,
      "Presets.save": ({ preset }) => presets.save(preset),
      "Presets.remove": ({ id }) => presets.remove(id),
    })
  }),
)
