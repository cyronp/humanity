import {
  type ActivityMap,
  activityMap,
  activityOf,
  type Approval,
  ciStateOf,
  editedPathsOf,
  isNoProject,
  type PullRequestFeed,
  type Session,
  THREAD_FILES_LIMIT,
  type ThreadTelemetry as Telemetry,
  type ThreadWork,
  SessionId,
} from "@humanity/contracts"
import {
  Context,
  type Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  PubSub,
  Schedule,
  Stream,
} from "effect"
import { isAbsolute, join, relative } from "node:path"
import { CheckpointStore } from "../checkpoints/CheckpointStore.ts"
import { CheckpointRepo } from "../db/CheckpointRepo.ts"
import { SessionRepo } from "../db/SessionRepo.ts"
import { ApprovalService } from "./ApprovalService.ts"
import { GitService } from "./GitService.ts"
import { ProjectService } from "./ProjectService.ts"
import { PullRequestFollower } from "./PullRequestFollower.ts"
import { PullRequestService } from "./PullRequestService.ts"
import { SessionEvents } from "./SessionEvents.ts"
import { threadBranch } from "./sessionHelpers.ts"

type Diff = Telemetry["diff"]

interface ChangedFile {
  readonly path: string
  readonly additions: number
  readonly deletions: number
}

interface Work {
  readonly diff: Diff
  readonly own: Omit<NonNullable<Telemetry["toReview"]>, "commits">
  readonly commits: number
}

export const TelemetryPace = Context.Reference<{
  readonly refresh: Duration.Input
  readonly outside: Duration.Input
}>("humanity/TelemetryPace", {
  defaultValue: () => ({ refresh: "3 seconds", outside: "10 seconds" }),
})

const MAX_TURNS_READ = 30

const totalsOf = (files: ReadonlyArray<ChangedFile>) => ({
  files: files.length,
  additions: files.reduce((sum, file) => sum + file.additions, 0),
  deletions: files.reduce((sum, file) => sum + file.deletions, 0),
})

const pullRequestKey = (session: Session, number: number) => `${session.projectId}#${number}`

export const pullRequestOwners = (
  sessions: ReadonlyArray<Session>,
  numberOf: (session: Session) => number | undefined,
): ReadonlySet<string> => {
  const latest = new Map<string, Session>()
  for (const session of sessions) {
    const number = numberOf(session)
    if (number === undefined) continue
    const key = pullRequestKey(session, number)
    const known = latest.get(key)
    if (known === undefined || session.updatedAt > known.updatedAt) latest.set(key, session)
  }
  return new Set([...latest.values()].map((session) => session.id))
}

const sessionOf = (approval: Approval): string =>
  approval._tag === "change" ? approval.change.sessionId : approval.confirmation.sessionId

export const pullRequestOf = (
  feed: PullRequestFeed | undefined,
  own: boolean,
): Telemetry["pullRequest"] => {
  const pullRequest = feed?.pullRequest
  if (pullRequest === undefined || pullRequest === null) return null
  return {
    number: pullRequest.number,
    state: pullRequest.state,
    ci: ciStateOf((feed?.checks ?? []).map((check) => check.status)),
    own,
    mergesWhenReady: feed?.mergeWhenReady != null,
  }
}

const live = (session: Session) => session.status !== "ended" && session.archivedAt == null

export class ThreadTelemetry extends Context.Service<
  ThreadTelemetry,
  {
    readonly watch: Stream.Stream<ReadonlyArray<Telemetry>>
    readonly nothingLeft: (session: Session) => Effect.Effect<boolean>
    readonly activityMap: (projectId: string) => Effect.Effect<ActivityMap>
  }
>()("humanity/ThreadTelemetry") {
  static readonly layer = Layer.effect(
    ThreadTelemetry,
    Effect.gen(function* () {
      const events = yield* SessionEvents
      const approvals = yield* ApprovalService
      const git = yield* GitService
      const repo = yield* SessionRepo
      const pullRequests = yield* PullRequestService
      const follower = yield* PullRequestFollower
      const projects = yield* ProjectService
      const checkpoints = yield* CheckpointStore
      const checkpointRepo = yield* CheckpointRepo
      const fs = yield* FileSystem.FileSystem
      const pace = yield* TelemetryPace

      const activity = new Map<string, { readonly toolUseId: string; readonly text: string }>()
      const editing = new Map<string, Map<string, ReadonlyArray<string>>>()
      const backgroundAgents = new Map<string, number>()
      const works = new Map<string, Work>()
      const pulses = new Map<string, string>()
      const gitDirs = new Map<string, { readonly own: string; readonly common: string }>()
      const heads = new Map<string, string>()
      const dirty = new Set<string>()
      const changed = yield* PubSub.sliding<void>(1)
      yield* Effect.addFinalizer(() => PubSub.shutdown(changed))
      const notify = PubSub.publish(changed, undefined).pipe(Effect.asVoid)

      const defaultBranchOf = (session: Session) =>
        projects.get(session.projectId).pipe(
          Effect.map((project) => project.defaultBranch),
          Effect.orElseSucceed(() => "main"),
        )

      const changedIn = (folder: string) =>
        git
          .diffStat(folder)
          .pipe(Effect.orElseSucceed((): ReadonlyArray<ChangedFile> => []))

      const lastTouched = (session: Session) =>
        Effect.gen(function* () {
          const last = Option.getOrUndefined(yield* checkpointRepo.lastTurnChanges(session.id))
          if (last === undefined || last.folder !== session.worktreePath) return new Set<string>()
          return new Set(
            yield* checkpoints.changedPaths(
              session.id,
              last.folder,
              last.startCommit,
              last.endCommit,
            ),
          )
        }).pipe(Effect.orElseSucceed(() => new Set<string>()))

      const everTouched = (session: Session) =>
        Effect.gen(function* () {
          const turns = (yield* checkpointRepo.listTurnRecords(session.id))
            .filter((turn) => turn.folder === session.worktreePath)
            .slice(-MAX_TURNS_READ)
          const paths = yield* Effect.forEach(
            turns,
            (turn) =>
              checkpoints
                .changedPaths(session.id, turn.folder, turn.startCommit, turn.endCommit)
                .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => [])),
            { concurrency: 4 },
          )
          return new Set(paths.flat())
        })

      const commitsOf = (session: Session) =>
        Effect.gen(function* () {
          const branch = threadBranch(session)
          const main = yield* defaultBranchOf(session)
          if (!session.inWorktree || branch === null || branch === main) return 0
          const known = (ref: string) => git.hasCommit(session.worktreePath, ref)
          const bases = yield* Effect.filter([`origin/${main}`, main], known)
          if (bases.length === 0) return 0
          const pullRequest = (yield* pullRequests.cachedFeed(session))?.pullRequest ?? null
          const settled = pullRequest?.state === "merged" || pullRequest?.state === "closed"
          if (settled && !(yield* known(pullRequest.headSha))) return 0
          const start = Option.getOrUndefined(yield* checkpointRepo.earliest(session.id))?.head
          const started = start != null && (yield* known(start)) ? [start] : []
          return yield* git.countCommits(session.worktreePath, `refs/heads/${branch}`, [
            ...bases,
            ...started,
            ...(settled ? [pullRequest.headSha] : []),
          ])
        }).pipe(Effect.orElseSucceed(() => 0))

      const workOf = (session: Session, alone: boolean) =>
        Effect.gen(function* () {
          if (isNoProject(session.projectId)) {
            return { diff: null, own: totalsOf([]), commits: 0 } satisfies Work
          }
          const commits = yield* commitsOf(session)
          const changed = yield* changedIn(session.worktreePath)
          const touched =
            changed.length === 0 || (session.inWorktree && alone)
              ? undefined
              : yield* lastTouched(session)
          return {
            diff:
              changed.length === 0
                ? null
                : {
                    ...totalsOf(changed),
                    paths: changed.slice(0, THREAD_FILES_LIMIT).map((file) => file.path),
                  },
            own: totalsOf(
              touched === undefined ? changed : changed.filter((file) => touched.has(file.path)),
            ),
            commits,
          } satisfies Work
        })

      const nothingLeft = (session: Session) =>
        Effect.gen(function* () {
          if ((backgroundAgents.get(session.id) ?? 0) > 0) return false
          const beside = (yield* repo.listAll).filter(
            (each) => live(each) && each.worktreePath === session.worktreePath,
          )
          const { own, commits } = yield* workOf(session, beside.length === 1)
          return own.files === 0 && commits === 0
        })

      const touchedAt = (path: string) =>
        fs.stat(path).pipe(
          Effect.map((info) =>
            Option.match(info.mtime, { onNone: () => "", onSome: (at) => String(at.getTime()) }),
          ),
          Effect.orElseSucceed(() => ""),
        )

      const pulseOf = (session: Session) =>
        Effect.gen(function* () {
          if (isNoProject(session.projectId)) return ""
          const dirs =
            gitDirs.get(session.worktreePath) ?? (yield* git.gitDirs(session.worktreePath))
          gitDirs.set(session.worktreePath, dirs)
          const main = yield* defaultBranchOf(session)
          const times = yield* Effect.forEach(
            [
              join(dirs.own, "index"),
              join(dirs.own, "logs", "HEAD"),
              join(dirs.common, "logs", "refs", "heads", main),
              join(dirs.common, "logs", "refs", "remotes", "origin", main),
            ],
            touchedAt,
          )
          return times.join(" ")
        }).pipe(Effect.orElseSucceed(() => ""))

      const refreshDirty = Effect.gen(function* () {
        if (dirty.size === 0) return
        const ids = [...dirty]
        dirty.clear()
        const sessions = (yield* repo.listAll).filter(live)
        const byId = new Map<string, Session>(
          sessions.map((session) => [session.id, session] as const),
        )
        const inFolder = new Map<string, number>()
        for (const { worktreePath } of sessions) {
          inFolder.set(worktreePath, (inFolder.get(worktreePath) ?? 0) + 1)
        }
        const byFolder = new Map<string, Array<Session>>()
        for (const id of ids) {
          const session = byId.get(id)
          if (session === undefined) {
            works.delete(id)
            pulses.delete(id)
            continue
          }
          const group = byFolder.get(session.worktreePath)
          if (group === undefined) byFolder.set(session.worktreePath, [session])
          else group.push(session)
        }
        yield* Effect.forEach(
          [...byFolder.values()],
          (group) =>
            Effect.gen(function* () {
              // Capture pulses before inspecting git so any concurrent write invalidates the next tick.
              for (const session of group) {
                pulses.set(session.id, yield* pulseOf(session))
              }
              const commitsBySession = new Map<string, number>()
              for (const session of group) {
                commitsBySession.set(
                  session.id,
                  isNoProject(session.projectId) ? 0 : yield* commitsOf(session),
                )
              }
              const folder = group[0]!.worktreePath
              const needsGit = group.some((session) => !isNoProject(session.projectId))
              const changed = needsGit ? yield* changedIn(folder) : []
              for (const session of group) {
                if (isNoProject(session.projectId)) {
                  works.set(session.id, { diff: null, own: totalsOf([]), commits: 0 })
                  continue
                }
                const alone = inFolder.get(session.worktreePath) === 1
                const touched =
                  changed.length === 0 || (session.inWorktree && alone)
                    ? undefined
                    : yield* lastTouched(session)
                works.set(session.id, {
                  diff:
                    changed.length === 0
                      ? null
                      : {
                          ...totalsOf(changed),
                          paths: changed.slice(0, THREAD_FILES_LIMIT).map((file) => file.path),
                        },
                  own: totalsOf(
                    touched === undefined
                      ? changed
                      : changed.filter((file) => touched.has(file.path)),
                  ),
                  commits: commitsBySession.get(session.id) ?? 0,
                })
              }
            }),
          { concurrency: 4, discard: true },
        )
        yield* notify
      })

      const noticeOutsideChanges = Effect.gen(function* () {
        for (const session of (yield* repo.listAll).filter(live)) {
          if (dirty.has(session.id) || !works.has(session.id)) continue
          if ((yield* pulseOf(session)) !== pulses.get(session.id)) dirty.add(session.id)
        }
      })

      const toReviewOf = (session: Session) =>
        Effect.gen(function* () {
          const work = works.get(session.id)
          if (work === undefined) return null
          const commits = work.commits > 0 && (yield* follower.unheard(session)) ? 0 : work.commits
          return work.own.files === 0 && commits === 0 ? null : { ...work.own, commits }
        })

      const headOf = (feed: PullRequestFeed | undefined) =>
        feed?.pullRequest == null ? "" : `${feed.pullRequest.state} ${feed.pullRequest.headSha}`

      const snapshot = Effect.gen(function* () {
        const sessions = (yield* repo.listAll).filter(live)
        const pending = yield* approvals.listPending
        const counts = new Map<string, number>()
        for (const approval of pending) {
          const id = sessionOf(approval)
          counts.set(id, (counts.get(id) ?? 0) + 1)
        }
        const feeds = new Map(
          yield* Effect.forEach(
            sessions,
            (session) =>
              Effect.map(pullRequests.cachedFeed(session), (feed) => [session.id, feed] as const),
            { concurrency: 4 },
          ),
        )
        const owners = pullRequestOwners(
          sessions,
          (session) => feeds.get(session.id)?.pullRequest?.number,
        )
        return yield* Effect.forEach(
          sessions,
          (session) =>
            Effect.gen(function* () {
              const feed = feeds.get(session.id)
              const head = headOf(feed)
              if (!works.has(session.id) || heads.get(session.id) !== head) dirty.add(session.id)
              heads.set(session.id, head)
              return {
                sessionId: SessionId.make(session.id),
                pending: counts.get(session.id) ?? 0,
                activity:
                  session.status === "running" ? (activity.get(session.id)?.text ?? null) : null,
                backgroundAgents: backgroundAgents.get(session.id) ?? 0,
                diff: works.get(session.id)?.diff ?? null,
                toReview: yield* toReviewOf(session),
                pullRequest: pullRequestOf(feed, owners.has(session.id)),
              } satisfies Telemetry
            }),
          { concurrency: 4 },
        )
      })

      yield* Effect.forkScoped(
        Effect.gen(function* () {
          const all = yield* events.subscribeAll
          const feeds = yield* pullRequests.subscribeFeeds
          yield* Effect.forkScoped(
            Stream.fromSubscription(feeds).pipe(Stream.runForEach(() => notify)),
          )
          yield* Stream.fromSubscription(all).pipe(
            Stream.runForEach(({ sessionId, event }) =>
              Effect.gen(function* () {
                switch (event._tag) {
                  case "ToolCallStarted":
                    activity.set(sessionId, {
                      toolUseId: event.toolCall.toolUseId,
                      text: activityOf(event.toolCall.toolName, event.toolCall.input),
                    })
                    {
                      const paths = editedPathsOf(event.toolCall.toolName, event.toolCall.input)
                      if (paths.length > 0) {
                        const own = editing.get(sessionId) ?? new Map()
                        own.set(event.toolCall.toolUseId, paths)
                        editing.set(sessionId, own)
                      }
                    }
                    return yield* notify
                  case "ToolCallFinished":
                    dirty.add(sessionId)
                    editing.get(sessionId)?.delete(event.toolCall.toolUseId)
                    if (activity.get(sessionId)?.toolUseId === event.toolCall.toolUseId) {
                      activity.delete(sessionId)
                    }
                    return yield* notify
                  case "SessionStatusChanged":
                  case "SessionUpdated":
                  case "TurnChangesRecorded":
                    dirty.add(sessionId)
                    if (event._tag === "SessionStatusChanged" && event.status !== "running") {
                      activity.delete(sessionId)
                      if (event.status !== "waiting_for_human") editing.delete(sessionId)
                    }
                    return yield* notify
                  case "TasksChanged": {
                    const agents = event.tasks.filter(
                      (task) => task.kind === "agent" && task.background,
                    ).length
                    if (agents === (backgroundAgents.get(sessionId) ?? 0)) return
                    if (agents === 0) backgroundAgents.delete(sessionId)
                    else backgroundAgents.set(sessionId, agents)
                    dirty.add(sessionId)
                    return yield* notify
                  }
                  case "ApprovalRequested":
                  case "ApprovalResolved":
                    return yield* notify
                  default:
                    return
                }
              }),
            ),
          )
        }),
      )

      yield* Effect.forkScoped(
        refreshDirty.pipe(Effect.repeat(Schedule.spaced(pace.refresh)), Effect.ignore),
      )
      yield* Effect.forkScoped(
        noticeOutsideChanges.pipe(Effect.repeat(Schedule.spaced(pace.outside)), Effect.ignore),
      )

      const watch: Stream.Stream<ReadonlyArray<Telemetry>> = Stream.unwrap(
        Effect.gen(function* () {
          const updates = yield* PubSub.subscribe(changed)
          return Stream.concat(Stream.succeed(undefined), Stream.fromSubscription(updates)).pipe(
            Stream.mapEffect(() => snapshot),
          )
        }),
      )

      const insideOf = (folder: string, path: string) => {
        const own = isAbsolute(path) ? relative(folder, path) : path
        return own === "" || own.startsWith("..") || isAbsolute(own)
          ? undefined
          : own.replaceAll("\\", "/")
      }

      const projectMap = (projectId: string) =>
        Effect.gen(function* () {
          const sessions = (yield* repo.listAll).filter(
            (session) => live(session) && session.projectId === projectId,
          )
          const folders = new Map<string, ReadonlyArray<string>>()
          for (const { worktreePath } of sessions) {
            if (folders.has(worktreePath)) continue
            folders.set(
              worktreePath,
              isNoProject(projectId)
                ? []
                : (yield* changedIn(worktreePath)).map((file) => file.path),
            )
          }
          const threads = yield* Effect.forEach(
            sessions,
            (session) =>
              Effect.gen(function* () {
                const folder = session.worktreePath
                const changed = folders.get(folder) ?? []
                const alone = sessions.filter((each) => each.worktreePath === folder).length === 1
                return {
                  sessionId: session.id,
                  worktree: folder,
                  inWorktree: session.inWorktree,
                  activity:
                    session.status === "running" ? (activity.get(session.id)?.text ?? null) : null,
                  editing: [...(editing.get(session.id)?.values() ?? [])]
                    .flat()
                    .flatMap((path) => insideOf(folder, path) ?? []),
                  changed,
                  touched: alone || changed.length === 0 ? [] : [...(yield* everTouched(session))],
                } satisfies ThreadWork
              }),
            { concurrency: 4 },
          )
          return activityMap(
            threads.filter(
              (thread) =>
                thread.activity !== null || thread.editing.length > 0 || thread.changed.length > 0,
            ),
          )
        })

      return ThreadTelemetry.of({ watch, nothingLeft, activityMap: projectMap })
    }),
  )
}
