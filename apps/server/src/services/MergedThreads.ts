import { forgeTerms, isNoProject, type Project, type Session } from "@humanity/contracts"
import { Context, Effect, Layer, Stream } from "effect"
import { QueueRepo } from "../db/QueueRepo.ts"
import { SessionRepo } from "../db/SessionRepo.ts"
import { GitService } from "./GitService.ts"
import { PreferencesService } from "./PreferencesService.ts"
import { ProjectService } from "./ProjectService.ts"
import { type ProjectLookup, PullRequestService } from "./PullRequestService.ts"
import { SessionService } from "./SessionService.ts"
import { ThreadTelemetry } from "./ThreadTelemetry.ts"

const LOOK_EVERY = "1 minute"

const isResting = (session: Session) =>
  session.status === "idle" &&
  session.archivedAt == null &&
  session.pinnedAt == null &&
  session.cliSince == null

interface MergeMatch {
  readonly key: string
  readonly notice: string
}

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
      const git = yield* GitService
      const projects = yield* ProjectService

      const mergedPullRequest = (
        session: Session,
        since: string,
        lookup: ProjectLookup,
      ): Effect.Effect<MergeMatch | undefined> =>
        Effect.gen(function* () {
          const pullRequest = (yield* lookup.feed(session))?.pullRequest
          if (pullRequest?.state !== "merged" || pullRequest.mergedAt === null) return undefined
          const mergedAt = Date.parse(pullRequest.mergedAt)
          if (mergedAt < Date.parse(since)) return undefined
          const { url, lastAskedAt } = yield* repo.archivedFor(session.id)
          const wentOn = lastAskedAt !== null && Date.parse(lastAskedAt) > mergedAt
          if (url === pullRequest.url || wentOn) return undefined
          const { symbol } = forgeTerms(pullRequest.forge)
          return {
            key: pullRequest.url,
            notice: `Archived, now that ${symbol}${pullRequest.number} is merged.`,
          }
        })

      const mergedLocalBranch = (
        session: Session,
        since: string,
        byId: ReadonlyMap<string, Project>,
      ): Effect.Effect<MergeMatch | undefined> =>
        Effect.gen(function* () {
          if (isNoProject(session.projectId) || !session.inWorktree) return undefined
          const project = byId.get(session.projectId)
          if (project === undefined || session.branch === project.defaultBranch) return undefined
          const tip = yield* git
            .revParse(session.worktreePath, "HEAD")
            .pipe(Effect.orElseSucceed(() => undefined))
          if (tip === undefined) return undefined
          const baseCommit = yield* git
            .revParse(project.localPath, project.defaultBranch)
            .pipe(Effect.orElseSucceed(() => undefined))
          if (baseCommit === undefined) return undefined
          const committedAtRaw = yield* git
            .exec(session.worktreePath, ["show", "-s", "--format=%cI", tip])
            .pipe(Effect.orElseSucceed(() => ""))
          const committedAt = Date.parse(committedAtRaw.trim())
          const createdAt = Date.parse(session.createdAt)
          if (
            Number.isNaN(committedAt) ||
            committedAt < createdAt ||
            committedAt < Date.parse(since)
          ) {
            return undefined
          }
          const ancestor = yield* git
            .execResult(project.localPath, ["merge-base", "--is-ancestor", tip, baseCommit])
            .pipe(Effect.map((result) => result.exitCode === 0), Effect.orElseSucceed(() => false))
          if (!ancestor) return undefined
          const key = `branch:${project.defaultBranch}:${tip}`
          const { url, lastAskedAt } = yield* repo.archivedFor(session.id)
          const wentOn = lastAskedAt !== null && Date.parse(lastAskedAt) > committedAt
          if (url === key || wentOn) return undefined
          return {
            key,
            notice: `Archived, now that ${session.branch} is merged into ${project.defaultBranch}.`,
          }
        })

      const look = Effect.gen(function* () {
        const { archiveMergedSince } = yield* preferences.threads
        if (archiveMergedSince === null) return
        const lookup = yield* pullRequests.projectLookup
        const projectList = yield* projects.list
        const byId = new Map(projectList.map((project) => [project.id as string, project]))
        for (const session of (yield* repo.listLive).filter(isResting)) {
          const match =
            (yield* mergedPullRequest(session, archiveMergedSince, lookup)) ??
            (yield* mergedLocalBranch(session, archiveMergedSince, byId))
          if (match === undefined) continue
          if ((yield* queue.list(session.id)).length > 0) continue
          if (!(yield* telemetry.nothingLeft(session))) continue
          yield* repo.setArchivedFor(session.id, match.key)
          yield* sessions.tell(session.id, { notice: match.notice })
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
