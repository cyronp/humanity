import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Preset, PresetDraft } from "../domain/Preset.ts"
import { PresetInvalid, PresetNotFound } from "../Errors.ts"

export const PresetsRpcs = RpcGroup.make(
  Rpc.make("Presets.list", { success: Schema.Array(Preset) }),
  Rpc.make("Presets.save", {
    payload: { preset: PresetDraft },
    success: Preset,
    error: Schema.Union([PresetInvalid, PresetNotFound]),
  }),
  Rpc.make("Presets.remove", { payload: { id: Schema.String } }),
)
