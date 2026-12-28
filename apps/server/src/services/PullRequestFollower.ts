import type { Session } from "@humanity/contracts"
import { Clock, Context, Effect, Exit, Layer, Schedule, Scope } from "effect"
import { SessionRepo } from "../db/SessionRepo.ts"
import { ForgeSync, type ForgeTarget, forgeTargetKey } from "./ForgeSync.ts"
import { GitService } from "./GitService.ts"
import { ProjectService } from "./ProjectService.ts"
import { PullRequestService } from "./PullRequestService.ts"
import { threadBranch } from "./sessionHelpers.ts"

const LOOK_EVERY = "1 minute"
const MAX_FOLLOWED = 40
const FRESH_FOR_MS = 30 * 24 * 60 * 60_000

interface Followed {
  readonly target: ForgeTarget
  readonly at: string
}

const isOpenThread = (session: Session) =>
  session.status !== "ended" && session.archivedAt == null && threadBranch(session) !== null

export class PullRequestFollower extends Context.Service<
  PullRequestFollower,
  {
    readonly look: Effect.Effect<void>
    readonly unheard: (session: Session) => Effect.Effect<boolean>
  }
>()("humanity/PullRequestFollower") {
  static readonly layer = Layer.effect(
    PullRequestFollower,
    Effect.gen(function* () {
      const repo = yield* SessionRepo
      const projects = yield* ProjectService
      const git = yield* GitService
      const sync = yield* ForgeSync
      const pullRequests = yield* PullRequestService
      const outer = yield* Effect.scope
      const following = new Map<string, Scope.Closeable>()
      let looked = false

      const targetsIn = (projectId: string, sessions: ReadonlyArray<Session>) =>
        Effect.gen(function* () {
          const project = yield* projects.get(projectId)
          const onBranch = new Map<string, Session>()
          for (const session of sessions) {
            const branch = threadBranch(session)
            if (branch === null || branch === project.defaultBranch) continue
            if (!onBranch.has(branch)) onBranch.set(branch, session)
          }
          const pushed = yield* git.pushedBranches(project.localPath, [...onBranch.keys()])
          const found: Array<Followed> = []
          for (const [branch, session] of onBranch) {
            const target = yield* pullRequests.target(session)
            if (target === null) continue
            if (pushed.has(branch) || following.has(forgeTargetKey(target))) {
              found.push({ target, at: session.updatedAt })
            }
          }
          return found
        }).pipe(Effect.orElseSucceed((): ReadonlyArray<Followed> => []))

      const look = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const open = (yield* repo.listAll)
          .filter(
            (session) =>
              isOpenThread(session) && now - Date.parse(session.updatedAt) < FRESH_FOR_MS,
          )
          .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        const byProject = new Map<string, Array<Session>>()
        for (const session of open) {
          const members = byProject.get(session.projectId) ?? []
          members.push(session)
          byProject.set(session.projectId, members)
        }
        const found = (yield* Effect.forEach(byProject, ([projectId, sessions]) =>
          targetsIn(projectId, sessions),
        )).flat()
        const wanted = new Map(
          found
            .toSorted((a, b) => b.at.localeCompare(a.at))
            .slice(0, MAX_FOLLOWED)
            .map(({ target }) => [forgeTargetKey(target), target]),
        )
        for (const [key, scope] of following) {
          if (wanted.has(key)) continue
          following.delete(key)
          yield* Scope.close(scope, Exit.void)
        }
        for (const [key, target] of wanted) {
          if (following.has(key)) continue
          const scope = yield* Scope.fork(outer)
          following.set(key, scope)
          yield* sync.follow(target).pipe(Scope.provide(scope))
        }
        looked = true
      })

      const unheard = (session: Session) =>
        Effect.gen(function* () {
          if (!looked) return true
          const target = yield* pullRequests.target(session)
          return (
            target !== null &&
            following.has(forgeTargetKey(target)) &&
            sync.peek(target) === undefined
          )
        })

      yield* Effect.forkScoped(
        look.pipe(
          Effect.catchCause((cause) => Effect.logWarning("could not follow pull requests", cause)),
          Effect.repeat(Schedule.spaced(LOOK_EVERY)),
        ),
      )

      return PullRequestFollower.of({ look, unheard })
    }),
  )
}
