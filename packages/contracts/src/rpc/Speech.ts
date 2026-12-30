import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { SpeechDownload, SpeechModelId } from "../domain/Speech.ts"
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
)
