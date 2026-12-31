import { QueueUnavailable, type Session, type SessionNotFound } from "@humanity/contracts"
import { Effect, Option } from "effect"
import { type QueueRepo, queuedView } from "../db/QueueRepo.ts"
import type { SessionEvents } from "./SessionEvents.ts"

export function makeMessageDelivery({
  queue,
  events,
  get,
}: {
  readonly queue: QueueRepo["Service"]
  readonly events: SessionEvents["Service"]
  readonly get: (id: string) => Effect.Effect<Session, SessionNotFound>
}) {
  const publishQueue = (sessionId: string) =>
    Effect.flatMap(queue.list(sessionId), (records) =>
      Effect.andThen(
        events.publish(sessionId, { _tag: "QueueChanged", queued: records.map(queuedView) }),
        events.publishListChanged,
      ),
    )

  const reorderQueue = Effect.fn("SessionService.reorderQueue")(function* (
    sessionId: string,
    queuedIds: ReadonlyArray<string>,
  ) {
    yield* get(sessionId)
    yield* queue.reorder(sessionId, queuedIds)
    yield* publishQueue(sessionId)
  })

  const takeQueued = (sessionId: string, queuedId: string) =>
    Effect.gen(function* () {
      const taken = yield* queue.take(sessionId, queuedId)
      if (Option.isNone(taken)) {
        return yield* new QueueUnavailable({
          reason: "That message is no longer waiting: it was sent or removed.",
        })
      }
      yield* publishQueue(sessionId)
      return taken.value
    })

  const unqueue = Effect.fn("SessionService.unqueue")(function* (
    sessionId: string,
    queuedId: string,
  ) {
    yield* get(sessionId)
    const record = yield* takeQueued(sessionId, queuedId)
    return { text: record.text, attachments: record.uploads }
  })

  const editQueued = (sessionId: string, id: string, original: string, text: string) =>
    Effect.gen(function* () {
      yield* get(sessionId)
      if (!text.trim() || !(yield* queue.edit(sessionId, id, original, text)))
        return yield* new QueueUnavailable({
          reason: "The message changed or was already sent. Your edit was not sent.",
        })
      yield* publishQueue(sessionId)
    })
  return { publishQueue, reorderQueue, takeQueued, unqueue, editQueued }
}
