import { LiveOutput, streamOutput } from "./liveOutput.ts"
import type { AppEvent, SessionEvent } from "@humanity/contracts"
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
  "TodosChanged",
  "QueueChanged",
  "UsageUpdated",
])

export class SessionEvents extends Context.Service<
  SessionEvents,
  {
    readonly toolOutput: (sessionId: string, only?: string) => ReturnType<typeof streamOutput>
    readonly partial: (sessionId: string) => ReturnType<LiveOutput["snapshot"]> | undefined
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
    readonly publishApp: (event: AppEvent) => Effect.Effect<{ readonly heard: boolean }>
    readonly subscribeApp: Effect.Effect<PubSub.Subscription<AppEvent>, never, Scope.Scope>
    readonly forget: (sessionId: string) => Effect.Effect<void>
  }
>()("humanity/SessionEvents") {
  static readonly layer = Layer.effect(
    SessionEvents,
    Effect.gen(function* () {
      const outputs = new Map<string, LiveOutput>()
      const hubs = new Map<string, PubSub.PubSub<SessionEvent>>()
      const listChanged = yield* PubSub.sliding<void>(1)
      const app = yield* PubSub.sliding<AppEvent>(256)
      let windows = 0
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
          Effect.andThen(
            PubSub.shutdown(listChanged),
            Effect.andThen(PubSub.shutdown(all), PubSub.shutdown(app)),
          ),
        ),
      )

      return SessionEvents.of({
        partial: (id) => outputs.get(id)?.snapshot(),
        toolOutput: (id, only) => streamOutput(() => outputs.get(id), only),
        publish: (sessionId, event) =>
          Effect.suspend(() => {
            if (
              event._tag === "SessionStatusChanged" &&
              event.status !== "running" &&
              event.status !== "waiting_for_human"
            )
              outputs.delete(sessionId)
            if (
              event._tag === "ToolOutputDelta" ||
              event._tag === "TextDelta" ||
              event._tag === "ThinkingDelta"
            ) {
              if (!outputs.has(sessionId)) outputs.set(sessionId, new LiveOutput())
              if (event._tag === "ToolOutputDelta") {
                outputs.get(sessionId)!.append(event)
                return Effect.void
              }
            }
            outputs.get(sessionId)?.observe(event)
            return Effect.flatMap(hub(sessionId), (pubsub) => PubSub.publish(pubsub, event)).pipe(
              Effect.andThen(
                FORWARDED.has(event._tag) ? PubSub.publish(all, { sessionId, event }) : Effect.void,
              ),
              Effect.asVoid,
            )
          }),
        subscribeAll: PubSub.subscribe(all),
        subscribe: (sessionId) => Effect.flatMap(hub(sessionId), PubSub.subscribe),
        publishListChanged: PubSub.publish(listChanged, undefined).pipe(Effect.asVoid),
        subscribeListChanged: PubSub.subscribe(listChanged),
        publishApp: (event) =>
          Effect.map(PubSub.publish(app, event), () => ({ heard: windows > 0 })),
        subscribeApp: Effect.acquireRelease(
          Effect.sync(() => void windows++),
          () => Effect.sync(() => void windows--),
        ).pipe(Effect.andThen(PubSub.subscribe(app))),
        forget: (sessionId) =>
          Effect.suspend(() => {
            outputs.delete(sessionId)
            const existing = hubs.get(sessionId)
            if (existing === undefined) return Effect.void
            hubs.delete(sessionId)
            return PubSub.shutdown(existing)
          }),
      })
    }),
  )
}
