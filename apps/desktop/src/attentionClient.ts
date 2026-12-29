import { SessionsRpcs } from "@humanity/contracts"
import { Effect, Stream } from "effect"
import { RpcClient } from "effect/rpc"
import { type Attention, attentionOf, NO_ATTENTION, sameAttention } from "./attention.ts"
import { makeDesktopRpcProtocol } from "./updatesClient.ts"

export const watchAttentionWithProtocol = (options: {
  readonly onChange: (attention: Attention) => void
}): Effect.Effect<never, never, RpcClient.Protocol> => {
  let last = NO_ATTENTION
  const publish = (attention: Attention) =>
    Effect.sync(() => {
      if (sameAttention(attention, last)) return
      last = attention
      options.onChange(attention)
    })

  const session = Effect.gen(function* () {
    const client = yield* RpcClient.make(SessionsRpcs, { flatten: true })
    yield* client("Sessions.watchAll", undefined).pipe(
      Stream.zipLatestWith(client("Sessions.watchTelemetry", undefined), attentionOf),
      Stream.runForEach(publish),
    )
  }).pipe(Effect.scoped)

  return session.pipe(
    Effect.ignore,
    Effect.andThen(publish(NO_ATTENTION)),
    Effect.andThen(Effect.sleep("2 seconds")),
    Effect.forever,
  )
}

export const watchAttention = (options: {
  readonly origin: string
  readonly readToken: () => string
  readonly onChange: (attention: Attention) => void
}): Effect.Effect<never> =>
  watchAttentionWithProtocol(options).pipe(
    Effect.provide(makeDesktopRpcProtocol(options.origin, options.readToken)),
  )
