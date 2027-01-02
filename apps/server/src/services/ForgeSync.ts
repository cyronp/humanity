import type { PullRequest, PullRequestFeed } from "@humanity/contracts"
import {
  Clock,
  Context,
  Effect,
  Fiber,
  Layer,
  Option,
  PubSub,
  Queue,
  Result,
  Schema,
  type Scope,
  Stream,
} from "effect"
import { ForgeBackground } from "./ForgeGate.ts"
import { makeForgeClients } from "./forgeClient.ts"

export const ForgeTarget = Schema.Union([
  Schema.Struct({
    forge: Schema.Literal("github"),
    fullName: Schema.String,
    branch: Schema.String,
  }),
  Schema.Struct({
    forge: Schema.Literal("gitlab"),
    host: Schema.String,
    fullPath: Schema.String,
    branch: Schema.String,
  }),
])
export type ForgeTarget = typeof ForgeTarget.Type

const OPEN_POLL_MS = 60_000
const FOLLOW_POLL_MS = 5 * 60_000
const SLOW_POLL_MS = 15 * 60_000
const SETTLE_POLL_MS = 15_000
const MIN_SPACING_MS = 5_000
const TOKEN_RECHECK_MS = 60_000

export const EMPTY_FEED: PullRequestFeed = {
  pullRequest: null,
  checks: [],
  comments: [],
  fetchedAt: null,
  problem: null,
  pausedUntil: null,
  needsToken: false,
  mergeWhenReady: null,
}

type Known = Pick<PullRequestFeed, "pullRequest" | "checks">

const checksRunning = (feed: Known) =>
  feed.checks.some((check) => check.status === "queued" || check.status === "running")

export const nextPollDelay = (feed: Known) => {
  const state = feed.pullRequest?.state
  if (state === "closed") return SLOW_POLL_MS
  if (state === "merged") return checksRunning(feed) ? OPEN_POLL_MS : null
  return OPEN_POLL_MS
}

export const nextFollowDelay = (feed: Known) => {
  const watched = nextPollDelay(feed)
  return watched === OPEN_POLL_MS && !checksRunning(feed) ? FOLLOW_POLL_MS : watched
}

interface Entry {
  readonly target: ForgeTarget
  readonly hub: PubSub.PubSub<PullRequestFeed>
  readonly wakes: Queue.Queue<void>
  feed: PullRequestFeed | undefined
  watchers: number
  followers: number
  poller: Fiber.Fiber<unknown> | undefined
  dueAt: number | null
  lastAskedAt: number
  failures: number
  manual: boolean
  settling: boolean
}

export const forgeTargetKey = (target: ForgeTarget) =>
  target.forge === "github"
    ? `github\n${target.fullName.toLowerCase()}\n${target.branch}`
    : `gitlab\n${target.host.toLowerCase()}\n${target.fullPath.toLowerCase()}\n${target.branch}`

export class ForgeSync extends Context.Service<
  ForgeSync,
  {
    readonly watch: (target: ForgeTarget) => Stream.Stream<PullRequestFeed>
    readonly follow: (target: ForgeTarget) => Effect.Effect<void, never, Scope.Scope>
    readonly attend: (target: ForgeTarget) => Effect.Effect<void, never, Scope.Scope>
    readonly again: (target: ForgeTarget) => Effect.Effect<void>
    readonly refresh: (target: ForgeTarget) => Effect.Effect<void>
    readonly changed: (target: ForgeTarget) => Effect.Effect<void>
    readonly opened: (target: ForgeTarget, pullRequest: PullRequest) => Effect.Effect<void>
    readonly updated: (target: ForgeTarget, pullRequest: PullRequest) => Effect.Effect<void>
    readonly peek: (target: ForgeTarget) => PullRequestFeed | undefined
    readonly subscribeFeeds: Effect.Effect<PubSub.Subscription<void>, never, Scope.Scope>
  }
>()("humanity/ForgeSync") {
  static readonly layer = Layer.effect(
    ForgeSync,
    Effect.gen(function* () {
      const forgeOf = yield* makeForgeClients
      const scope = yield* Effect.scope
      const entries = new Map<string, Entry>()
      const feedsChanged = yield* PubSub.sliding<void>(1)
      const peek = (target: ForgeTarget) => entries.get(forgeTargetKey(target))?.feed

      const entryOf = (target: ForgeTarget) =>
        Effect.gen(function* () {
          const key = forgeTargetKey(target)
          const existing = entries.get(key)
          if (existing !== undefined) return existing
          const hub = yield* PubSub.unbounded<PullRequestFeed>()
          const wakes = yield* Queue.sliding<void>(1)
          const raced = entries.get(key)
          if (raced !== undefined) return raced
          const created: Entry = {
            target,
            hub,
            wakes,
            feed: undefined,
            watchers: 0,
            followers: 0,
            poller: undefined,
            dueAt: 0,
            lastAskedAt: 0,
            failures: 0,
            manual: false,
            settling: false,
          }
          entries.set(key, created)
          return created
        })

      const publish = (entry: Entry, feed: PullRequestFeed) =>
        Effect.suspend(() => {
          entry.feed = feed
          return PubSub.publish(entry.hub, feed).pipe(
            Effect.andThen(PubSub.publish(feedsChanged, undefined)),
          )
        }).pipe(Effect.asVoid)

      const hasToken = (target: ForgeTarget) => forgeOf(target).hasToken

      const ask = (target: ForgeTarget) =>
        Effect.gen(function* () {
          const forge = forgeOf(target)
          const found = yield* forge.find(target.branch)
          if (Option.isNone(found)) return { pullRequest: null, checks: [], comments: [] }
          const pullRequest = found.value
          const [checks, comments] = yield* Effect.all(
            [forge.checks(pullRequest), forge.comments(pullRequest)],
            { concurrency: 2 },
          )
          return { pullRequest, checks, comments }
        })

      const turn = (entry: Entry) =>
        Effect.gen(function* () {
          const manual = entry.manual
          const settling = entry.settling
          entry.manual = false
          entry.settling = false
          const now = yield* Clock.currentTimeMillis
          const known = entry.feed ?? EMPTY_FEED
          const authenticated = yield* hasToken(entry.target)

          if (!authenticated && !manual) {
            entry.dueAt = now + TOKEN_RECHECK_MS
            if (entry.feed === undefined || !known.needsToken) {
              yield* publish(entry, { ...known, needsToken: true })
            }
            return
          }

          entry.lastAskedAt = now
          const answer = yield* ask(entry.target).pipe(
            Effect.provideService(ForgeBackground, !manual && !settling),
            Effect.result,
          )

          if (Result.isSuccess(answer)) {
            entry.failures = 0
            const feed: PullRequestFeed = {
              ...answer.success,
              fetchedAt: new Date(now).toISOString(),
              problem: null,
              pausedUntil: null,
              needsToken: !authenticated,
              mergeWhenReady: null,
            }
            const delay = entry.watchers > 0 ? nextPollDelay(feed) : nextFollowDelay(feed)
            entry.dueAt = !authenticated
              ? now + TOKEN_RECHECK_MS
              : settling
                ? now + Math.min(delay ?? SETTLE_POLL_MS, SETTLE_POLL_MS)
                : delay === null
                  ? null
                  : now + delay
            return yield* publish(entry, feed)
          }

          const error = answer.failure
          entry.failures += 1
          const resetAt =
            error._tag === "GitHubRateLimited" || error._tag === "GitLabRateLimited"
              ? error.resetAt
              : undefined
          const limited = resetAt !== undefined
          const resumeAt = typeof resetAt === "string" ? Date.parse(resetAt) : null
          entry.dueAt =
            resumeAt !== null && resumeAt > now
              ? resumeAt + 1_000
              : now + Math.min(OPEN_POLL_MS * 2 ** (entry.failures - 1), SLOW_POLL_MS)
          yield* publish(entry, {
            ...known,
            problem: error.message,
            pausedUntil: limited ? new Date(entry.dueAt).toISOString() : null,
            needsToken: !authenticated,
          })
        })

      const poll = (entry: Entry): Effect.Effect<never> =>
        Effect.gen(function* () {
          while (true) {
            const now = yield* Clock.currentTimeMillis
            if (entry.dueAt !== null && entry.dueAt <= now) {
              yield* turn(entry)
            } else if (entry.dueAt === null) {
              yield* Queue.take(entry.wakes)
            } else {
              yield* Queue.take(entry.wakes).pipe(Effect.timeoutOption(entry.dueAt - now))
            }
          }
        })

      const hurry = (entry: Entry, dueAt: number) =>
        Effect.suspend(() => {
          entry.dueAt = entry.dueAt === null ? dueAt : Math.min(entry.dueAt, dueAt)
          return Queue.offer(entry.wakes, undefined)
        }).pipe(Effect.asVoid)

      const attach = (entry: Entry, as: "watchers" | "followers") =>
        Effect.gen(function* () {
          entry[as] += 1
          if (entry.poller === undefined) {
            entry.poller = yield* Effect.forkIn(poll(entry), scope)
          } else if (as === "watchers" && entry.feed !== undefined && entry.dueAt !== null) {
            const delay = nextPollDelay(entry.feed)
            if (delay !== null) yield* hurry(entry, entry.lastAskedAt + delay)
          }
        })

      const detach = (entry: Entry, as: "watchers" | "followers") =>
        Effect.suspend(() => {
          entry[as] -= 1
          if (entry.watchers + entry.followers > 0 || entry.poller === undefined) {
            return Effect.void
          }
          const poller = entry.poller
          entry.poller = undefined
          return Fiber.interrupt(poller)
        })

      const watch = (target: ForgeTarget) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const entry = yield* entryOf(target)
            const subscription = yield* PubSub.subscribe(entry.hub)
            yield* Effect.acquireRelease(attach(entry, "watchers"), () => detach(entry, "watchers"))
            const updates = Stream.fromSubscription(subscription)
            return entry.feed === undefined
              ? updates
              : Stream.concat(Stream.make(entry.feed), updates)
          }),
        )

      const attachedAs = (as: "watchers" | "followers") => (target: ForgeTarget) =>
        Effect.gen(function* () {
          const entry = yield* entryOf(target)
          yield* Effect.acquireRelease(attach(entry, as), () => detach(entry, as))
        })

      const again = (target: ForgeTarget) =>
        Effect.suspend(() => {
          const entry = entries.get(forgeTargetKey(target))
          return entry?.feed === undefined ? Effect.void : publish(entry, entry.feed)
        })

      const refresh = (target: ForgeTarget) =>
        Effect.gen(function* () {
          const entry = yield* entryOf(target)
          entry.manual = true
          yield* hurry(entry, 0)
        })

      const changed = (target: ForgeTarget) =>
        Effect.gen(function* () {
          const entry = yield* entryOf(target)
          entry.settling = true
          yield* hurry(entry, entry.lastAskedAt + MIN_SPACING_MS)
        })

      const opened = (target: ForgeTarget, pullRequest: PullRequest) =>
        Effect.gen(function* () {
          const entry = yield* entryOf(target)
          const now = yield* Clock.currentTimeMillis
          yield* publish(entry, {
            ...(entry.feed ?? EMPTY_FEED),
            pullRequest,
            checks: [],
            comments: [],
            fetchedAt: new Date(now).toISOString(),
            problem: null,
            pausedUntil: null,
          })
          entry.settling = true
          yield* hurry(entry, now + MIN_SPACING_MS)
        })

      const updated = (target: ForgeTarget, pullRequest: PullRequest) =>
        Effect.gen(function* () {
          const entry = yield* entryOf(target)
          const now = yield* Clock.currentTimeMillis
          yield* publish(entry, {
            ...(entry.feed ?? EMPTY_FEED),
            pullRequest,
            fetchedAt: new Date(now).toISOString(),
          })
          entry.settling = true
          yield* hurry(entry, now + MIN_SPACING_MS)
        })

      return ForgeSync.of({
        watch,
        follow: attachedAs("followers"),
        attend: attachedAs("watchers"),
        again,
        refresh,
        changed,
        opened,
        updated,
        peek,
        subscribeFeeds: PubSub.subscribe(feedsChanged),
      })
    }),
  )
}
