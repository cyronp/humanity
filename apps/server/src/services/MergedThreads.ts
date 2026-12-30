import { forgeTerms, type Session } from "@humanity/contracts"
import { Context, Effect, Layer, Stream } from "effect"
import { QueueRepo } from "../db/QueueRepo.ts"
import { SessionRepo } from "../db/SessionRepo.ts"
import { PreferencesService } from "./PreferencesService.ts"
import { type ProjectLookup, PullRequestService } from "./PullRequestService.ts"
import { SessionService } from "./SessionService.ts"
import { ThreadTelemetry } from "./ThreadTelemetry.ts"

const LOOK_EVERY = "1 minute"

const isResting = (session: Session) =>
  session.status === "idle" &&
  session.archivedAt == null &&
  session.pinnedAt == null &&
  session.cliSince == null

export class MergedThreads extends Context.Service<
  MergedThreads,
  { readonly look: Effect.Effect<void> }
>()("humanity/MergedThreads") {
  static readonly layer = Layer.effect(
    MergedThreads,
    Effect.gen(function* () {
      const preferences = yield* PreferencesService
      const pullRequests = yield* PullRequestService
      const sessions = yield* SessionService
      const telemetry = yield* ThreadTelemetry
      const queue = yield* QueueRepo
      const repo = yield* SessionRepo

      const mergedSince = (session: Session, since: string, lookup: ProjectLookup) =>
        Effect.gen(function* () {
          const pullRequest = (yield* lookup.feed(session))?.pullRequest
          if (pullRequest?.state !== "merged" || pullRequest.mergedAt === null) return undefined
          const mergedAt = Date.parse(pullRequest.mergedAt)
          if (mergedAt < Date.parse(since)) return undefined
          const { url, lastAskedAt } = yield* repo.archivedFor(session.id)
          const wentOn = lastAskedAt !== null && Date.parse(lastAskedAt) > mergedAt
          return url === pullRequest.url || wentOn ? undefined : pullRequest
        })

      const look = Effect.gen(function* () {
        const { archiveMergedSince } = yield* preferences.threads
        if (archiveMergedSince === null) return
        const lookup = yield* pullRequests.projectLookup
        for (const session of (yield* repo.listLive).filter(isResting)) {
          const pullRequest = yield* mergedSince(session, archiveMergedSince, lookup)
          if (pullRequest === undefined) continue
          if ((yield* queue.list(session.id)).length > 0) continue
          if (!(yield* telemetry.nothingLeft(session))) continue
          const { symbol } = forgeTerms(pullRequest.forge)
          yield* repo.setArchivedFor(session.id, pullRequest.url)
          yield* sessions.tell(session.id, {
            notice: `Archived, now that ${symbol}${pullRequest.number} is merged.`,
          })
          yield* sessions.setArchived(session.id, true)
        }
      }).pipe(
        Effect.catchCause((cause) => Effect.logWarning("could not archive merged threads", cause)),
      )

      const feeds = yield* pullRequests.subscribeFeeds
      yield* Effect.forkScoped(
        Stream.merge(Stream.fromSubscription(feeds), Stream.tick(LOOK_EVERY)).pipe(
          Stream.runForEach(() => look),
        ),
      )

      return MergedThreads.of({ look })
    }),
  )
}
