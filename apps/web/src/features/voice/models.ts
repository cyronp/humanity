import type { SpeechModelId } from "@humanity/contracts"
import { Effect, Stream } from "effect"
import { Atom } from "effect/reactivity"
import { HumanityClient, keys } from "@/lib/rpc"

export const installedModelsAtom = HumanityClient.query("Speech.installed", undefined, {
  reactivityKeys: [keys.speech],
})

export const installModelAtom = HumanityClient.runtime
  .fn(
    (model: SpeechModelId) =>
      Stream.unwrap(
        HumanityClient.use((client) => Effect.succeed(client("Speech.install", { model }))),
      ).pipe(Stream.map((download) => ({ model, ...download }))),
    { reactivityKeys: [keys.speech] },
  )
  .pipe(Atom.keepAlive)

export const voiceModelsStatusAtom = HumanityClient.query("Speech.voiceModels", undefined, {
  reactivityKeys: [keys.speech],
})

export const installVoiceModelAtom = HumanityClient.runtime
  .fn(
    (modelId: string) =>
      Stream.unwrap(
        HumanityClient.use((client) =>
          Effect.succeed(client("Speech.installVoiceModel", { modelId })),
        ),
      ).pipe(Stream.map((download) => ({ modelId, ...download }))),
    { reactivityKeys: [keys.speech] },
  )
  .pipe(Atom.keepAlive)

export const removeVoiceModelAtom = HumanityClient.mutation("Speech.removeVoiceModel")
