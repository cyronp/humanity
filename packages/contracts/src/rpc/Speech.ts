import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { SpeechDownload, SpeechModelId, VoiceModelsStatus } from "../domain/Speech.ts"
import { SpeechDownloadFailed } from "../Errors.ts"

export const SpeechRpcs = RpcGroup.make(
  Rpc.make("Speech.installed", {
    success: Schema.Array(SpeechModelId),
  }),
  Rpc.make("Speech.install", {
    payload: { model: SpeechModelId },
    success: SpeechDownload,
    error: SpeechDownloadFailed,
    stream: true,
  }),
  Rpc.make("Speech.voiceModels", {
    success: VoiceModelsStatus,
  }),
  Rpc.make("Speech.installVoiceModel", {
    payload: { modelId: Schema.String },
    success: SpeechDownload,
    error: SpeechDownloadFailed,
    stream: true,
  }),
  Rpc.make("Speech.removeVoiceModel", {
    payload: { modelId: Schema.String },
    error: SpeechDownloadFailed,
  }),
)
