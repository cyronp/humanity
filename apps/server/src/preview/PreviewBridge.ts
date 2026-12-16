import type {
  PreviewAgentAction,
  PreviewAgentOutcome,
  PreviewAgentRequest,
} from "@humanity/contracts"
import { Context, Deferred, Duration, Effect, Layer, Option, PubSub, Stream } from "effect"
import { randomUUID } from "node:crypto"

export const NO_BROWSER_WINDOW =
  "No Humanity window has this thread open, so its Browser can't be reached. Ask the human to open the thread in Humanity (the desktop app, for console errors, screenshots and inspecting the page)."

export const browserTimedOut = (seconds: number) =>
  `The thread's Browser did not answer within ${seconds} seconds. The page may still be loading, or the window was closed.`

interface Channel {
  readonly pubsub: PubSub.PubSub<PreviewAgentRequest>
  subscribers: number
}

export class PreviewBridge extends Context.Service<
  PreviewBridge,
  {
    readonly requests: (sessionId: string) => Stream.Stream<PreviewAgentRequest>
    readonly reply: (requestId: string, outcome: PreviewAgentOutcome) => Effect.Effect<void>
    readonly ask: (
      sessionId: string,
      action: PreviewAgentAction,
      timeout: Duration.Input,
    ) => Effect.Effect<PreviewAgentOutcome>
    readonly connected: (sessionId: string) => boolean
  }
>()("humanity/PreviewBridge") {
  static readonly layer = Layer.effect(
    PreviewBridge,
    Effect.sync(() => {
      const channels = new Map<string, Channel>()
      const pending = new Map<string, Deferred.Deferred<PreviewAgentOutcome>>()

      const channelOf = (sessionId: string) =>
        Effect.gen(function* () {
          const existing = channels.get(sessionId)
          if (existing !== undefined) return existing
          const created: Channel = {
            pubsub: yield* PubSub.unbounded<PreviewAgentRequest>(),
            subscribers: 0,
          }
          channels.set(sessionId, created)
          return created
        })

      const requests = (sessionId: string) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const channel = yield* channelOf(sessionId)
            const subscription = yield* PubSub.subscribe(channel.pubsub)
            channel.subscribers++
            yield* Effect.addFinalizer(() =>
              Effect.sync(() => {
                channel.subscribers--
              }),
            )
            return Stream.fromSubscription(subscription)
          }),
        )

      const reply = (requestId: string, outcome: PreviewAgentOutcome) =>
        Effect.suspend(() => {
          const waiting = pending.get(requestId)
          if (waiting === undefined) return Effect.void
          pending.delete(requestId)
          return Deferred.succeed(waiting, outcome).pipe(Effect.asVoid)
        })

      const connected = (sessionId: string) => (channels.get(sessionId)?.subscribers ?? 0) > 0

      const ask = (sessionId: string, action: PreviewAgentAction, timeout: Duration.Input) =>
        Effect.gen(function* () {
          const channel = channels.get(sessionId)
          if (channel === undefined || channel.subscribers === 0) {
            return { _tag: "Refused", reason: NO_BROWSER_WINDOW } as const
          }
          const id = randomUUID()
          const answered = yield* Deferred.make<PreviewAgentOutcome>()
          pending.set(id, answered)
          yield* PubSub.publish(channel.pubsub, { id, action })
          const outcome = yield* Deferred.await(answered).pipe(
            Effect.timeoutOption(timeout),
            Effect.ensuring(Effect.sync(() => pending.delete(id))),
          )
          return Option.getOrElse(outcome, (): PreviewAgentOutcome => ({
            _tag: "Refused",
            reason: browserTimedOut(Math.round(Duration.toSeconds(timeout))),
          }))
        })

      return PreviewBridge.of({ requests, reply, ask, connected })
    }),
  )
}
