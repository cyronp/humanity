import type { Session, SessionNotFound, SessionStatus } from "@humanity/contracts"
import { Effect } from "effect"
import type { SessionRepo } from "../db/SessionRepo.ts"
import type { ActiveRun } from "./turnService.ts"
export function makeRecoveryService({
  get,
  repo,
  ensureRun,
  beginTurn,
  setStatus,
}: {
  readonly get: (id: string) => Effect.Effect<Session, SessionNotFound>
  readonly repo: SessionRepo["Service"]
  readonly ensureRun: (session: Session) => Effect.Effect<ActiveRun>
  readonly beginTurn: (id: string, state: ActiveRun) => Effect.Effect<void>
  readonly setStatus: (id: string, status: SessionStatus) => Effect.Effect<void>
}) {
  const resendAfterFallback = (sessionId: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      const session = yield* get(sessionId)
      const last = yield* repo.latestMessage(sessionId, "user")
      if (last?.content._tag !== "user") return
      const handoff = yield* repo.getPendingHandoff(sessionId)
      const state = yield* ensureRun(session)
      yield* beginTurn(sessionId, state)
      if (handoff !== null) state.handoffSent = true
      yield* setStatus(sessionId, "running")
      const mentions = last.content.mentions ?? []
      yield* state.run.send({
        text: [...(handoff === null ? [] : [handoff]), last.content.text].join("\n\n"),
        attachments: [],
        ...(mentions.length === 0 ? {} : { mentions }),
      })
    }).pipe(
      Effect.catch((error) =>
        Effect.logWarning("could not send the message again after the resume failed", {
          sessionId,
          error: String(error),
        }),
      ),
    )

  return resendAfterFallback
}
