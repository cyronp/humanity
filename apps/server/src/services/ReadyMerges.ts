import {
  forgeTerms,
  MergeMethod,
  type MergeWhenReady,
  plural,
  type PullRequestCheck,
} from "@humanity/contracts"
import {
  Clock,
  Context,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Result,
  Schema,
  Scope,
  Stream,
} from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { SessionRepo } from "../db/SessionRepo.ts"
import { type ForgeError, makeForgeClients } from "./forgeClient.ts"
import { ForgeBackground } from "./ForgeGate.ts"
import { ForgeSync, type ForgeTarget, forgeTargetKey } from "./ForgeSync.ts"
import { SessionService } from "./SessionService.ts"

const REFUSALS_BEFORE_GIVING_UP = 3

export const ReadyMergePace = Context.Reference<{ readonly checksAppear: Duration.Input }>(
  "humanity/ReadyMergePace",
  { defaultValue: () => ({ checksAppear: "2 minutes" }) },
)

export const MERGED_HOW: Readonly<Record<MergeMethod, string>> = {
  squash: "squashed",
  merge: "with a merge commit",
  rebase: "rebased",
}

const Target = Schema.Union([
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

const Row = Schema.Struct({
  target: Schema.String,
  target_json: Schema.String,
  session_id: Schema.String,
  number: Schema.Int,
  method: MergeMethod,
  head_sha: Schema.String,
  asked_at: Schema.String,
})

export interface ReadyMerge {
  readonly sessionId: string
  readonly number: number
  readonly method: MergeMethod
  readonly headSha: string
}

interface Held extends ReadyMerge {
  readonly key: string
  readonly target: ForgeTarget
  readonly askedAt: string
  readonly scope: Scope.Closeable
  waitingFor: string | null
  seenAt: string | null
  refusals: number
}

export const checksToWaitFor = (checks: ReadonlyArray<PullRequestCheck>): string | null => {
  const count = (...statuses: ReadonlyArray<PullRequestCheck["status"]>) =>
    checks.filter((check) => statuses.includes(check.status)).length
  const failing = count("failure", "cancelled")
  if (failing > 0) return `${plural(failing, "failing check")} to pass`
  const running = count("queued", "running")
  return running > 0 ? `${plural(running, "check")} to finish` : null
}

const isRefusal = (error: ForgeError) => {
  switch (error._tag) {
    case "GitHubRequestFailed":
    case "GitLabRequestFailed":
      return error.status >= 400 && error.status < 500
    case "GitHubNotAuthenticated":
    case "GitLabNotAuthenticated":
      return true
    default:
      return false
  }
}

export class ReadyMerges extends Context.Service<
  ReadyMerges,
  {
    readonly stateOf: (target: ForgeTarget) => MergeWhenReady | null
    readonly hold: (target: ForgeTarget, merge: ReadyMerge) => Effect.Effect<void>
    readonly letGo: (target: ForgeTarget) => Effect.Effect<void>
  }
>()("humanity/ReadyMerges") {
  static readonly layer = Layer.effect(
    ReadyMerges,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const sync = yield* ForgeSync
      const sessions = yield* SessionService
      const repo = yield* SessionRepo
      const forgeOf = yield* makeForgeClients
      const pace = yield* ReadyMergePace
      const outer = yield* Effect.scope
      const pending = new Map<string, Held>()

      const start = (target: ForgeTarget, askedAt: string, merge: ReadyMerge) =>
        Effect.gen(function* () {
          const scope = yield* Scope.fork(outer)
          const held: Held = {
            ...merge,
            key: forgeTargetKey(target),
            target,
            askedAt,
            scope,
            waitingFor: null,
            seenAt: null,
            refusals: 0,
          }
          pending.set(held.key, held)
          yield* sync.attend(target).pipe(Scope.provide(scope))
        })

      const release = (held: Held) =>
        Effect.gen(function* () {
          if (pending.get(held.key) !== held) return
          pending.delete(held.key)
          yield* sql`DELETE FROM ready_merges WHERE target = ${held.key}`.pipe(Effect.orDie)
          yield* Scope.close(held.scope, Exit.void)
          yield* sync.again(held.target)
        })

      const wait = (held: Held, waitingFor: string | null) =>
        Effect.suspend(() => {
          if (held.waitingFor === waitingFor) return Effect.void
          held.waitingFor = waitingFor
          return sync.again(held.target)
        })

      const give = (held: Held, message: { readonly notice: string; readonly agent?: string }) =>
        Effect.andThen(release(held), sessions.tell(held.sessionId, message)).pipe(Effect.ignore)

      const mergeNow = (held: Held) =>
        Effect.gen(function* () {
          const feed = sync.peek(held.target)
          if (feed?.fetchedAt == null || feed.fetchedAt === held.seenAt) return
          if (feed.problem !== null || Date.parse(feed.fetchedAt) < Date.parse(held.askedAt)) return
          held.seenAt = feed.fetchedAt
          if (Option.isNone(yield* repo.get(held.sessionId))) return yield* release(held)

          const { symbol, site } = forgeTerms(held.target.forge)
          const name = `${symbol}${held.number}`
          const stop = (why: string) =>
            give(held, { notice: `${name} ${why}, so it no longer merges when ready.` })
          const { pullRequest, checks } = feed
          if (pullRequest === null || pullRequest.number !== held.number) {
            return yield* stop(`is gone from ${site}`)
          }
          if (pullRequest.state === "merged") return yield* release(held)
          if (pullRequest.state === "closed") return yield* stop("was closed")
          if (pullRequest.state === "draft") return yield* stop("is a draft again")
          if (pullRequest.headSha !== held.headSha) {
            return yield* give(held, {
              notice: `${name} has new commits, so it no longer merges when ready. Look at them, then turn it on again.`,
            })
          }

          const checksLeft = checksToWaitFor(checks)
          if (checksLeft !== null) return yield* wait(held, checksLeft)
          const now = yield* Clock.currentTimeMillis
          const waited = now - Date.parse(held.askedAt)
          if (checks.length === 0 && waited < Duration.toMillis(pace.checksAppear)) {
            return yield* wait(held, "its checks to show up")
          }

          const forge = forgeOf(held.target)
          const readiness = yield* forge
            .readiness(pullRequest)
            .pipe(Effect.provideService(ForgeBackground, true), Effect.result)
          if (Result.isFailure(readiness)) return yield* wait(held, `${site} to answer`)
          if (readiness.success.kind === "waiting") {
            return yield* wait(held, readiness.success.for)
          }
          if (readiness.success.kind === "unsettled") {
            yield* wait(held, `${site} to work out if it can merge`)
            return yield* sync.changed(held.target)
          }
          if (pending.get(held.key) !== held) return

          const merged = yield* forge.merge(pullRequest, held.method).pipe(Effect.result)
          if (Result.isSuccess(merged)) {
            const how = MERGED_HOW[held.method]
            yield* release(held)
            yield* sync.updated(held.target, merged.success)
            return yield* give(held, {
              notice: `Merged ${name} into ${merged.success.base}, ${how}, once it was ready.`,
              agent: `Humanity merged ${name} into ${merged.success.base}, ${how}, as the human had asked it to once the ${forge.noun} was ready. This branch's work is now on ${merged.success.base}; don't push more commits to this ${forge.noun}.`,
            })
          }
          held.refusals += 1
          if (isRefusal(merged.failure) && held.refusals >= REFUSALS_BEFORE_GIVING_UP) {
            return yield* give(held, {
              notice: `${name} was not merged. ${merged.failure.message} It no longer merges when ready.`,
            })
          }
          yield* wait(held, `${site} to accept the merge`)
          yield* sync.changed(held.target)
        })

      const settle = Effect.suspend(() =>
        Effect.forEach(
          [...pending.values()],
          (held) =>
            mergeNow(held).pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("could not see if a pull request is ready", cause),
              ),
            ),
          { discard: true },
        ),
      )

      const feeds = yield* sync.subscribeFeeds
      yield* Effect.forkScoped(Stream.fromSubscription(feeds).pipe(Stream.runForEach(() => settle)))

      const rows = yield* SqlSchema.findAll({
        Request: Schema.Void,
        Result: Row,
        execute: () => sql`SELECT * FROM ready_merges`,
      })(undefined).pipe(
        Effect.catch((error) =>
          Effect.as(Effect.logWarning("Ignoring unreadable merges", String(error)), []),
        ),
      )
      for (const row of rows) {
        const target = Schema.decodeUnknownOption(Schema.fromJsonString(Target))(row.target_json)
        if (Option.isNone(target)) continue
        yield* start(target.value, row.asked_at, {
          sessionId: row.session_id,
          number: row.number,
          method: row.method,
          headSha: row.head_sha,
        })
      }

      const letGo = (target: ForgeTarget) =>
        Effect.suspend(() => {
          const held = pending.get(forgeTargetKey(target))
          return held === undefined ? Effect.void : release(held)
        })

      const hold = Effect.fn("ReadyMerges.hold")(function* (
        target: ForgeTarget,
        merge: ReadyMerge,
      ) {
        yield* letGo(target)
        const askedAt = new Date(yield* Clock.currentTimeMillis).toISOString()
        yield* sql`
          INSERT INTO ready_merges ${sql.insert({
            target: forgeTargetKey(target),
            target_json: JSON.stringify(target),
            session_id: merge.sessionId,
            number: merge.number,
            method: merge.method,
            head_sha: merge.headSha,
            asked_at: askedAt,
          })}
        `.pipe(Effect.orDie)
        yield* start(target, askedAt, merge)
        yield* sync.again(target)
        yield* sync.refresh(target)
      })

      return ReadyMerges.of({
        stateOf: (target) => {
          const held = pending.get(forgeTargetKey(target))
          return held === undefined ? null : { method: held.method, waitingFor: held.waitingFor }
        },
        hold,
        letGo,
      })
    }),
  )
}
