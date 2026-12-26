import {
  activityOf,
  type Approval,
  ciStateOf,
  type PullRequestFeed,
  type Session,
  THREAD_FILES_LIMIT,
  type ThreadTelemetry as Telemetry,
  SessionId,
} from "@humanity/contracts"
import { countChanges } from "@humanity/diff"
import { Context, Effect, Layer, PubSub, Schedule, Stream } from "effect"
import { SessionRepo } from "../db/SessionRepo.ts"
import { ApprovalService } from "./ApprovalService.ts"
import { GitService } from "./GitService.ts"
import { PullRequestService } from "./PullRequestService.ts"
import { SessionEvents } from "./SessionEvents.ts"

type Diff = Telemetry["diff"]

const sessionOf = (approval: Approval): string =>
  approval._tag === "change" ? approval.change.sessionId : approval.confirmation.sessionId

export const pullRequestOf = (feed: PullRequestFeed | undefined): Telemetry["pullRequest"] => {
  const pullRequest = feed?.pullRequest
  if (pullRequest === undefined || pullRequest === null) return null
  return {
    number: pullRequest.number,
    state: pullRequest.state,
    ci: ciStateOf((feed?.checks ?? []).map((check) => check.status)),
  }
}

const live = (session: Session) => session.status !== "ended" && session.archivedAt == null

export class ThreadTelemetry extends Context.Service<
  ThreadTelemetry,
  { readonly watch: Stream.Stream<ReadonlyArray<Telemetry>> }
>()("humanity/ThreadTelemetry") {
  static readonly layer = Layer.effect(
    ThreadTelemetry,
    Effect.gen(function* () {
      const events = yield* SessionEvents
      const approvals = yield* ApprovalService
      const git = yield* GitService
      const repo = yield* SessionRepo
      const pullRequests = yield* PullRequestService

      const activity = new Map<string, { readonly toolUseId: string; readonly text: string }>()
      const backgroundAgents = new Map<string, number>()
      const diffs = new Map<string, Diff>()
      const dirty = new Set<string>()
      const changed = yield* PubSub.sliding<void>(1)
      yield* Effect.addFinalizer(() => PubSub.shutdown(changed))
      const notify = PubSub.publish(changed, undefined).pipe(Effect.asVoid)

      const diffOf = (session: Session) =>
        git.diff(session.worktreePath).pipe(
          Effect.map((diff): Diff => {
            const counts = diff.files.reduce(
              (sum, file) => {
                const { added, removed } = countChanges(file.hunks)
                return { additions: sum.additions + added, deletions: sum.deletions + removed }
              },
              { additions: 0, deletions: 0 },
            )
            return diff.files.length === 0
              ? null
              : {
                  files: diff.files.length,
                  ...counts,
                  paths: diff.files.slice(0, THREAD_FILES_LIMIT).map((file) => file.filePath),
                }
          }),
          Effect.orElseSucceed((): Diff => null),
        )

      const refreshDirty = Effect.gen(function* () {
        if (dirty.size === 0) return
        const ids = [...dirty]
        dirty.clear()
        for (const id of ids) {
          const found = yield* repo.get(id)
          if (found._tag === "None" || !live(found.value)) {
            diffs.delete(id)
            continue
          }
          diffs.set(id, yield* diffOf(found.value))
        }
        yield* notify
      })

      const snapshot = Effect.gen(function* () {
        const sessions = (yield* repo.listAll).filter(live)
        const pending = yield* approvals.listPending
        const counts = new Map<string, number>()
        for (const approval of pending) {
          const id = sessionOf(approval)
          counts.set(id, (counts.get(id) ?? 0) + 1)
        }
        return yield* Effect.forEach(
          sessions,
          (session) =>
            Effect.gen(function* () {
              if (!diffs.has(session.id)) dirty.add(session.id)
              const feed = yield* pullRequests.cachedFeed(session.id)
              return {
                sessionId: SessionId.make(session.id),
                pending: counts.get(session.id) ?? 0,
                activity:
                  session.status === "running" ? (activity.get(session.id)?.text ?? null) : null,
                backgroundAgents: backgroundAgents.get(session.id) ?? 0,
                diff: diffs.get(session.id) ?? null,
                pullRequest: pullRequestOf(feed),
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
                    return yield* notify
                  case "ToolCallFinished":
                    dirty.add(sessionId)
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
        refreshDirty.pipe(Effect.repeat(Schedule.spaced("3 seconds")), Effect.ignore),
      )

      const watch: Stream.Stream<ReadonlyArray<Telemetry>> = Stream.unwrap(
        Effect.gen(function* () {
          const updates = yield* PubSub.subscribe(changed)
          return Stream.concat(Stream.succeed(undefined), Stream.fromSubscription(updates)).pipe(
            Stream.mapEffect(() => snapshot),
          )
        }),
      )

      return ThreadTelemetry.of({ watch })
    }),
  )
}
