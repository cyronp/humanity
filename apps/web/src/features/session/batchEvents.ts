import type { SessionEvent } from "@humanity/contracts"
import { Effect, Schedule, Sink, Stream } from "effect"
import { reduceSessionEvents, stripSessionDrafts, type SessionView } from "./state.ts"

const incremental = (event: SessionEvent) =>
  event._tag === "TextDelta" || event._tag === "ThinkingDelta" || event._tag === "ToolOutputDelta"

// A control event ends the batch immediately, after any preceding output.
const batch = Sink.fold<SessionEvent[], SessionEvent>(
  () => [],
  (events) => events.length < 512 && incremental(events[events.length - 1]!),
  (events, event) => {
    events.push(event)
    return Effect.succeed(events)
  },
)
export const batchSessionEvents = Stream.aggregateWithin(batch, Schedule.spaced("50 millis"))

export interface SessionFrame {
  readonly live: SessionView
  readonly stable: SessionView
}

// The workspace only needs updates at control events. Open command details read the live call.
export const sessionFrame = (
  previous: SessionFrame | undefined,
  events: ReadonlyArray<SessionEvent>,
): SessionFrame | undefined => {
  const live = reduceSessionEvents(previous?.live, events)
  if (!live) return undefined
  if (previous?.live === live) return previous
  const stable = previous && events.every(incremental) ? previous.stable : stripSessionDrafts(live)
  return { live, stable }
}
