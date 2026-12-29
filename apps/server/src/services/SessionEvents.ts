import type { SessionEvent } from "@humanity/contracts"
import { Context, Effect, Layer, PubSub, type Scope } from "effect"

const FORWARDED: ReadonlySet<SessionEvent["_tag"]> = new Set([
  "SessionStatusChanged",
  "SessionUpdated",
  "ToolCallStarted",
  "ToolCallFinished",
  "TasksChanged",
  "TurnChangesRecorded",
  "ApprovalRequested",
  "ApprovalResolved",
])

export class SessionEvents extends Context.Service<
  SessionEvents,
  {
    readonly publish: (sessionId: string, event: SessionEvent) => Effect.Effect<void>
    readonly subscribe: (
      sessionId: string,
    ) => Effect.Effect<PubSub.Subscription<SessionEvent>, never, Scope.Scope>
    readonly subscribeAll: Effect.Effect<
      PubSub.Subscription<{ readonly sessionId: string; readonly event: SessionEvent }>,
      never,
      Scope.Scope
    >
    readonly publishListChanged: Effect.Effect<void>
    readonly subscribeListChanged: Effect.Effect<PubSub.Subscription<void>, never, Scope.Scope>
    readonly forget: (sessionId: string) => Effect.Effect<void>
  }
>()("humanity/SessionEvents") {
  static readonly layer = Layer.effect(
    SessionEvents,
    Effect.gen(function* () {
      const hubs = new Map<string, PubSub.PubSub<SessionEvent>>()
      const listChanged = yield* PubSub.sliding<void>(1)
      const all = yield* PubSub.sliding<{
        readonly sessionId: string
        readonly event: SessionEvent
      }>(1024)

      const hub = (sessionId: string) =>
        Effect.gen(function* () {
          const existing = hubs.get(sessionId)
          if (existing !== undefined) return existing
          const created = yield* PubSub.unbounded<SessionEvent>()
          hubs.set(sessionId, created)
          return created
        })

      yield* Effect.addFinalizer(() =>
        Effect.andThen(
          Effect.forEach(hubs.values(), (pubsub) => PubSub.shutdown(pubsub), { discard: true }),
          Effect.andThen(PubSub.shutdown(listChanged), PubSub.shutdown(all)),
        ),
      )

      return SessionEvents.of({
        publish: (sessionId, event) =>
          Effect.flatMap(hub(sessionId), (pubsub) => PubSub.publish(pubsub, event)).pipe(
            Effect.andThen(
              FORWARDED.has(event._tag) ? PubSub.publish(all, { sessionId, event }) : Effect.void,
            ),
            Effect.asVoid,
          ),
        subscribeAll: PubSub.subscribe(all),
        subscribe: (sessionId) => Effect.flatMap(hub(sessionId), PubSub.subscribe),
        publishListChanged: PubSub.publish(listChanged, undefined).pipe(Effect.asVoid),
        subscribeListChanged: PubSub.subscribe(listChanged),
        forget: (sessionId) =>
          Effect.suspend(() => {
            const existing = hubs.get(sessionId)
            if (existing === undefined) return Effect.void
            hubs.delete(sessionId)
            return PubSub.shutdown(existing)
          }),
      })
    }),
  )
}
