import {
  type ActivityMap,
  activityMap,
  activityOf,
  mayChangeFiles,
  ciStateOf,
  editedPathsOf,
  isNoProject,
  limitResetsAt,
  progressOf,
  type PullRequestFeed,
  quotaExhausted,
  RESTART_NOTICE,
  type Session,
  stuckOf,
  stuckRunIn,
  type StuckStreaks,
  THREAD_FILES_LIMIT,
  type ThreadStop,
  type ThreadTelemetry as Telemetry,
  type ThreadWork,
  trackStuck,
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
import { QueueRepo } from "../db/QueueRepo.ts"
import { SessionRepo } from "../db/SessionRepo.ts"
import { ApprovalService } from "./ApprovalService.ts"
import { GitService } from "./GitService.ts"
import { PullRequestFollower } from "./PullRequestFollower.ts"
import { type ProjectLookup, PullRequestService } from "./PullRequestService.ts"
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

interface Pulse {
  readonly all: string
  readonly refs: string | undefined
}

const NO_PULSE: Pulse = { all: "", refs: undefined }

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

export const pullRequestOf = (
  feed: PullRequestFeed | undefined,
  own: boolean,
): Telemetry["pullRequest"] => {
  const pullRequest = feed?.pullRequest
  if (pullRequest === undefined || pullRequest === null) return null
  return {
    number: pullRequest.number,
    forge: pullRequest.forge,
    state: pullRequest.state,
    ci: ciStateOf((feed?.checks ?? []).map((check) => check.status)),
    own,
    mergesWhenReady: feed?.mergeWhenReady != null,
    ...(feed?.watchedUntil === undefined ? {} : { watchedUntil: feed.watchedUntil }),
  }
}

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
      const queue = yield* QueueRepo
      const pullRequests = yield* PullRequestService
      const follower = yield* PullRequestFollower
      const checkpoints = yield* CheckpointStore
      const checkpointRepo = yield* CheckpointRepo
      const fs = yield* FileSystem.FileSystem
      const pace = yield* TelemetryPace

      const activity = new Map<string, { readonly toolUseId: string; readonly text: string }>()
      const editing = new Map<string, Map<string, ReadonlyArray<string>>>()
      const backgroundAgents = new Map<string, number>()
      const progress = new Map<string, Telemetry["progress"]>()
      const streaks = new Map<string, StuckStreaks>()
      const stops = new Map<string, ThreadStop>()
      const works = new Map<string, Work>()
      const pulses = new Map<string, string>()
      const counted = new Map<string, { readonly key: string; readonly commits: number }>()
      const gitDirs = new Map<string, { readonly own: string; readonly common: string }>()
      const heads = new Map<string, string>()
      const dirty = new Set<string>()
      const changed = yield* PubSub.sliding<void>(1)
      yield* Effect.addFinalizer(() => PubSub.shutdown(changed))
      const notify = PubSub.publish(changed, undefined).pipe(Effect.asVoid)

      const stopOf = (session: Session): Effect.Effect<ThreadStop | null> =>
        Effect.gen(function* () {
          if (session.status === "interrupted") {
            const last = (yield* repo.lastMessage(session.id))?.content
            return last?._tag === "notice" && last.text === RESTART_NOTICE
              ? ({ _tag: "restart" } as const)
              : ({ _tag: "human" } as const)
          }
          if (session.status !== "error") return null
          const last = yield* repo.lastMessage(session.id, ["result", "user", "provider_switch"])
          if (last?.content._tag !== "result" || !last.content.isError) return null
          const { plan } = yield* repo.getUsage(session.id)
          const at = new Date(last.createdAt)
          if (!quotaExhausted(last.content.text ?? "", plan, at)) return null
          const [goesOnAt = null] = (yield* queue.list(session.id))
            .flatMap((record) => record.sendAt ?? [])
            .toSorted()
          return { _tag: "limit", resetsAt: limitResetsAt(plan, at), goesOnAt } as const
        }).pipe(Effect.catchCause(() => Effect.succeed(null)))

      const noteStop = (session: Session) =>
        Effect.map(stopOf(session), (stop) => {
          if (stop === null) stops.delete(session.id)
          else stops.set(session.id, stop)
        })

      const noteStopOf = (sessionId: string) =>
        Effect.flatMap(
          repo.get(sessionId),
          Option.match({ onNone: () => Effect.void, onSome: noteStop }),
        )

      const changedIn = (folder: string) =>
        git.diffStat(folder).pipe(Effect.orElseSucceed((): ReadonlyArray<ChangedFile> => []))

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
          const turns = yield* checkpointRepo.recentTurns(
            session.id,
            session.worktreePath,
            MAX_TURNS_READ,
          )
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

      const commitsOf = (session: Session, lookup: ProjectLookup, refs?: string | undefined) =>
        Effect.gen(function* () {
          if (!session.inWorktree) return 0
          const branch = threadBranch(session)
          const main = yield* lookup.defaultBranch(session)
          if (branch === null || branch === main) return 0
          const pullRequest = (yield* lookup.feed(session))?.pullRequest ?? null
          const settled = pullRequest?.state === "merged" || pullRequest?.state === "closed"
          const start = Option.getOrUndefined(yield* checkpointRepo.earliest(session.id))?.head
          const key =
            refs === undefined
              ? undefined
              : JSON.stringify([
                  session.worktreePath,
                  refs,
                  branch,
                  main,
                  start ?? null,
                  settled ? pullRequest.headSha : null,
                ])
          const last = counted.get(session.id)
          if (key !== undefined && last?.key === key) return last.commits
          const known = (ref: string) => git.hasCommit(session.worktreePath, ref)
          const bases = yield* Effect.filter([`origin/${main}`, main], known)
          if (bases.length === 0) return 0
          if (settled && !(yield* known(pullRequest.headSha))) return 0
          const started = start != null && (yield* known(start)) ? [start] : []
          const commits = yield* git.countCommits(session.worktreePath, `refs/heads/${branch}`, [
            ...bases,
            ...started,
            ...(settled ? [pullRequest.headSha] : []),
          ])
          if (key !== undefined) counted.set(session.id, { key, commits })
          return commits
        }).pipe(Effect.orElseSucceed(() => 0))

      const workOf = (session: Session, alone: boolean) =>
        Effect.gen(function* () {
          if (isNoProject(session.projectId)) {
            return { diff: null, own: totalsOf([]), commits: 0 } satisfies Work
          }
          const commits = yield* commitsOf(session, yield* pullRequests.projectLookup)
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
          const beside = (yield* repo.listLive).filter(
            (each) => each.worktreePath === session.worktreePath,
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

      const pulseOf = (session: Session, lookup: ProjectLookup) =>
        Effect.gen(function* () {
          if (isNoProject(session.projectId)) return NO_PULSE
          const dirs =
            gitDirs.get(session.worktreePath) ?? (yield* git.gitDirs(session.worktreePath))
          gitDirs.set(session.worktreePath, dirs)
          const main = yield* lookup.defaultBranch(session)
          const times = yield* Effect.forEach(
            [
              join(dirs.own, "index"),
              join(dirs.own, "logs", "HEAD"),
              join(dirs.common, "logs", "refs", "heads", main),
              join(dirs.common, "logs", "refs", "remotes", "origin", main),
            ],
            touchedAt,
          )
          const [, head] = times
          return {
            all: times.join(" "),
            refs: head === "" ? undefined : times.slice(1).join(" "),
          } satisfies Pulse
        }).pipe(Effect.orElseSucceed(() => NO_PULSE))

      // Reuse filesystem probes within a single pass. Never reuse a pulse across ticks.
      const pulseReader = (lookup: ProjectLookup) => {
        const seen = new Map<string, Pulse>()
        return (session: Session) =>
          Effect.gen(function* () {
            const key = session.projectId + "\0" + session.worktreePath
            let value = seen.get(key)
            if (value === undefined) {
              value = yield* pulseOf(session, lookup)
              seen.set(key, value)
            }
            return value
          })
      }

      const refreshDirty = Effect.gen(function* () {
        if (dirty.size === 0) return
        const lookup = yield* pullRequests.projectLookup
        const pulse = pulseReader(lookup)
        const ids = [...dirty]
        dirty.clear()
        const sessions = yield* repo.listLive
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
            counted.delete(id)
            progress.delete(id)
            streaks.delete(id)
            stops.delete(id)
            continue
          }
          yield* noteStop(session)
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
                pulses.set(session.id, (yield* pulse(session)).all)
              }
              const commitsBySession = new Map<string, number>()
              for (const session of group) {
                commitsBySession.set(
                  session.id,
                  isNoProject(session.projectId)
                    ? 0
                    : yield* commitsOf(session, lookup, (yield* pulse(session)).refs),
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
        const pulse = pulseReader(yield* pullRequests.projectLookup)
        for (const session of yield* repo.listLive) {
          if (dirty.has(session.id) || !works.has(session.id)) continue
          if ((yield* pulse(session)).all !== pulses.get(session.id)) dirty.add(session.id)
        }
      })

      const toReviewOf = (session: Session, unheard: boolean) => {
        const work = works.get(session.id)
        if (work === undefined) return null
        const commits = work.commits > 0 && unheard ? 0 : work.commits
        return work.own.files === 0 && commits === 0 ? null : { ...work.own, commits }
      }

      const headOf = (feed: PullRequestFeed | undefined) =>
        feed?.pullRequest == null ? "" : `${feed.pullRequest.state} ${feed.pullRequest.headSha}`

      const snapshot = Effect.gen(function* () {
        const sessions = yield* repo.listLive
        const counts = yield* approvals.pendingCounts
        const lookup = yield* pullRequests.projectLookup
        const feeds = new Map(
          yield* Effect.forEach(
            sessions,
            (session) =>
              Effect.map(
                lookup.target(session),
                (target) =>
                  [
                    session.id,
                    { feed: pullRequests.feedAt(target), unheard: follower.unheard(target) },
                  ] as const,
              ),
            { concurrency: 4 },
          ),
        )
        const owners = pullRequestOwners(
          sessions,
          (session) => feeds.get(session.id)?.feed?.pullRequest?.number,
        )
        return sessions.map((session) => {
          const { feed, unheard } = feeds.get(session.id)!
          const head = headOf(feed)
          if (!works.has(session.id) || heads.get(session.id) !== head) dirty.add(session.id)
          heads.set(session.id, head)
          return {
            sessionId: SessionId.make(session.id),
            pending: counts.get(session.id) ?? 0,
            activity:
              session.status === "running" ? (activity.get(session.id)?.text ?? null) : null,
            backgroundAgents: backgroundAgents.get(session.id) ?? 0,
            progress: session.status === "running" ? (progress.get(session.id) ?? null) : null,
            stuck:
              session.status === "running"
                ? stuckOf(stuckRunIn(streaks.get(session.id) ?? new Map()))
                : null,
            stopped:
              session.status === "error" || session.status === "interrupted"
                ? (stops.get(session.id) ?? null)
                : null,
            diff: works.get(session.id)?.diff ?? null,
            toReview: toReviewOf(session, unheard),
            pullRequest: pullRequestOf(feed, owners.has(session.id)),
          } satisfies Telemetry
        })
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
                    if (mayChangeFiles(event.toolCall.toolName)) dirty.add(sessionId)
                    editing.get(sessionId)?.delete(event.toolCall.toolUseId)
                    {
                      const own = streaks.get(sessionId) ?? new Map()
                      trackStuck(own, event.toolCall)
                      streaks.set(sessionId, own)
                    }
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
                      if (event.status !== "waiting_for_human") {
                        editing.delete(sessionId)
                        progress.delete(sessionId)
                        yield* noteStopOf(sessionId)
                      }
                    }
                    return yield* notify
                  case "TodosChanged":
                    progress.set(sessionId, progressOf(event.todos))
                    return yield* notify
                  case "QueueChanged":
                  case "UsageUpdated":
                    if (stops.get(sessionId)?._tag !== "limit") return
                    yield* noteStopOf(sessionId)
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

      const watch = yield* Stream.unwrap(
        Effect.gen(function* () {
          const updates = yield* PubSub.subscribe(changed)
          return Stream.concat(Stream.succeed(undefined), Stream.fromSubscription(updates)).pipe(
            Stream.mapEffect(() => snapshot),
          )
        }),
      ).pipe(Stream.share({ capacity: 1, replay: 1, strategy: "sliding" }))

      const insideOf = (folder: string, path: string) => {
        const own = isAbsolute(path) ? relative(folder, path) : path
        return own === "" || own.startsWith("..") || isAbsolute(own)
          ? undefined
          : own.replaceAll("\\", "/")
      }

      const projectMap = (projectId: string) =>
        Effect.gen(function* () {
          const sessions = (yield* repo.listLive).filter(
            (session) => session.projectId === projectId,
          )
          const counts = new Map<string, number>()
          const folders = new Map<string, ReadonlyArray<string>>()
          for (const { worktreePath } of sessions) {
            counts.set(worktreePath, (counts.get(worktreePath) ?? 0) + 1)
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
                const alone = counts.get(folder) === 1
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
