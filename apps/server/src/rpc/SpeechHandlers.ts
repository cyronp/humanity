import { SpeechRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { SpeechService } from "../speech/SpeechService.ts"

export const SpeechHandlers = SpeechRpcs.toLayer(
  Effect.gen(function* () {
    const speech = yield* SpeechService
    return SpeechRpcs.of({
      "Speech.installed": () => speech.installed,
      "Speech.install": ({ model }) => speech.install(model),
    })
  }),
)
