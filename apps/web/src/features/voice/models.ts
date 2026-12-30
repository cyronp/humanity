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
