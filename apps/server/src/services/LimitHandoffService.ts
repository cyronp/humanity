import {
  type AgentProvider,
  type AttachmentRejected,
  type BudgetReached,
  DEFAULT_ACCOUNT,
  describeChecksResult,
  type HandoffDestination,
  HandoffUnavailable,
  type LimitHandoff,
  limitHandoffMessage,
  type PlanUsage,
  type ProviderSwitchUnavailable,
  quotaExhausted,
  type Session,
  type SessionEnded,
  type SessionNotFound,
} from "@humanity/contracts"
import { Context, DateTime, Effect, Layer, Option } from "effect"
import { buildHandoff, historyEntries, latestPlan } from "../agent/handoff.ts"
import { QueueRepo } from "../db/QueueRepo.ts"
import { SessionRepo } from "../db/SessionRepo.ts"
import { ProviderAccounts } from "./ProviderAccounts.ts"
import { isBusy, unsentSwitch } from "./sessionHelpers.ts"
import { SessionService } from "./SessionService.ts"

const PROVIDERS: ReadonlyArray<AgentProvider> = ["claude-code", "codex", "kiro", "antigravity"]
const FULL = 100

export interface Destination {
  readonly provider: AgentProvider
  readonly model: string | null
  readonly accountId: string
}

const refuse = (reason: string) => new HandoffUnavailable({ reason })

const usedOf = (plan: PlanUsage | null | undefined): number | null => {
  const windows = [plan?.fiveHour, plan?.sevenDay].flatMap((window) => window?.utilization ?? [])
  return windows.length === 0 ? null : Math.max(...windows)
}

export class LimitHandoffService extends Context.Service<
  LimitHandoffService,
  {
    readonly prepare: (options: {
      readonly sessionId: string
      readonly destination?: Destination | undefined
      readonly excluded?: ReadonlyArray<number> | undefined
    }) => Effect.Effect<LimitHandoff, SessionNotFound | HandoffUnavailable>
    readonly confirm: (
      options: Destination & {
        readonly sessionId: string
        readonly message: string
        readonly excluded: ReadonlyArray<number>
        readonly retries: ReadonlyArray<string>
      },
    ) => Effect.Effect<
      Session,
      | SessionNotFound
      | SessionEnded
      | HandoffUnavailable
      | ProviderSwitchUnavailable
      | AttachmentRejected
      | BudgetReached
    >
  }
>()("humanity/LimitHandoffService") {
  static readonly layer = Layer.effect(
    LimitHandoffService,
    Effect.gen(function* () {
      const sessions = yield* SessionService
      const repo = yield* SessionRepo
      const queue = yield* QueueRepo
      const accounts = yield* ProviderAccounts
      const confirming = new Set<string>()

      const stopped = (sessionId: string) =>
        Effect.gen(function* () {
          const session = yield* sessions.get(sessionId)
          if (session.status === "ended") return yield* refuse("This thread has ended.")
          if (isBusy(session)) return yield* refuse("The agent is still working.")
          const messages = yield* repo.listMessages(sessionId)
          if (unsentSwitch(messages) !== undefined) {
            return yield* refuse("The thread already moved. Send your next message to go on.")
          }
          const last = messages.findLast(
            ({ content }) => content._tag === "result" || content._tag === "user",
          )?.content
          const error = last?._tag === "result" && last.isError ? (last.text ?? "") : null
          const { plan } = yield* repo.getUsage(sessionId)
          const now = DateTime.toDateUtc(yield* DateTime.now)
          if (!quotaExhausted(error, plan, now)) {
            return yield* refuse("The agent did not stop because its plan ran out.")
          }
          return { session, messages }
        })

      const destinationsOf = (session: Session) =>
        Effect.gen(function* () {
          const current = (yield* repo.getAccountId(session.id)) ?? DEFAULT_ACCOUNT
          const usage = new Map(
            (yield* sessions.otherAccountsUsage(session.id, false)).map((each) => [
              `${each.provider}:${each.accountId}`,
              usedOf(each.plan),
            ]),
          )
          const found: Array<HandoffDestination> = []
          for (const provider of PROVIDERS) {
            for (const account of yield* accounts[provider].accounts({ refresh: false })) {
              if (account.status.connection._tag !== "Connected") continue
              if (provider === session.provider && account.id === current) continue
              const quotaUsed = usage.get(`${provider}:${account.id}`) ?? null
              if (quotaUsed !== null && quotaUsed >= FULL) continue
              found.push({
                provider,
                accountId: account.id,
                accountName: account.name,
                model: null,
                quotaUsed,
              })
            }
          }
          return found.toSorted((a, b) => (a.quotaUsed ?? FULL) - (b.quotaUsed ?? FULL))
        })

      const previewOf = (
        session: Session,
        messages: Parameters<typeof historyEntries>[0],
        destination: Destination,
        excluded: ReadonlyArray<number>,
      ) =>
        Effect.gen(function* () {
          const toolCalls = yield* repo.listToolCalls(session.id)
          const parked = Option.filter(
            yield* repo.findParked(
              session.id,
              destination.provider,
              destination.accountId === DEFAULT_ACCOUNT ? null : destination.accountId,
            ),
            (earlier) => earlier.cwd === session.worktreePath,
          )
          const resumed = Option.isSome(parked)
          return buildHandoff({
            entries: historyEntries(messages, toolCalls, session.provider),
            since: Option.match(parked, {
              onNone: () => 1,
              onSome: (earlier) => earlier.seenEntries + 1,
            }),
            from: session.provider,
            to: destination.provider,
            resumed,
            ...(resumed ? {} : { plan: latestPlan(toolCalls) }),
            excluded,
          })
        })

      const prepare = Effect.fn("LimitHandoffService.prepare")(function* (options: {
        readonly sessionId: string
        readonly destination?: Destination | undefined
        readonly excluded?: ReadonlyArray<number> | undefined
      }) {
        const { session, messages } = yield* stopped(options.sessionId)
        const destinations = yield* destinationsOf(session)
        const wanted = options.destination
        const destination =
          wanted === undefined
            ? (destinations[0] ?? null)
            : (destinations.find(
                (each) => each.provider === wanted.provider && each.accountId === wanted.accountId,
              ) ?? null)
        const chosen =
          destination === null ? null : { ...destination, model: wanted?.model ?? null }
        const handoff =
          chosen === null
            ? undefined
            : yield* previewOf(session, messages, chosen, options.excluded ?? [])
        const todos = yield* repo.todos(session.id)
        const tasks = (todos?.items ?? [])
          .filter((item) => item.status !== "completed")
          .map((item) => item.text)
        const files = yield* sessions.diff(session.id).pipe(
          Effect.map((diff) => diff.files.map((file) => file.filePath)),
          Effect.orElseSucceed((): ReadonlyArray<string> => []),
        )
        const proof = yield* sessions.proofOfWork(session.id)
        const seen = new Set<string>()
        const checks: Array<string> = []
        for (const run of proof.runs) {
          for (const suite of run.suites) {
            if (seen.has(suite.name)) continue
            seen.add(suite.name)
            const passed = suite.result?.outcome === "passed"
            if (passed && run.freshness === "current" && !suite.definitionChanged) continue
            checks.push(
              suite.result === null
                ? `${suite.name} did not finish`
                : passed
                  ? `${suite.name} passed on earlier files`
                  : describeChecksResult(suite.result),
            )
          }
        }
        const waiting = yield* queue.list(session.id)
        const timed = waiting.filter((record) => record.sendAt != null)
        return {
          destinations,
          destination: chosen,
          preview:
            handoff === undefined
              ? null
              : {
                  text: handoff.text,
                  tokens: handoff.tokens,
                  included: handoff.included,
                  omitted: handoff.omitted,
                  cut: handoff.cut,
                  editable: true,
                  entries: handoff.entries,
                },
          message: limitHandoffMessage({
            tasks,
            files,
            checks,
            waiting: timed.map((record) => record.text),
          }),
          tasks,
          files,
          checks,
          retries: timed.map((record) => record.id),
        }
      })

      const confirm = Effect.fn("LimitHandoffService.confirm")(function* (
        options: Destination & {
          readonly sessionId: string
          readonly message: string
          readonly excluded: ReadonlyArray<number>
          readonly retries: ReadonlyArray<string>
        },
      ) {
        const { sessionId } = options
        if (confirming.has(sessionId)) return yield* refuse("The thread is already moving.")
        confirming.add(sessionId)
        return yield* Effect.gen(function* () {
          const { session, messages } = yield* stopped(sessionId)
          const preview = yield* previewOf(session, messages, options, options.excluded)
          if (preview === undefined || preview.included === 0) {
            return yield* refuse("There is nothing of the conversation left to hand off.")
          }
          yield* sessions.switchProvider(
            sessionId,
            options.provider,
            options.model,
            options.accountId,
          )
          if (options.excluded.length > 0) {
            yield* sessions.trimHandoff(sessionId, options.excluded)
          }
          for (const id of options.retries) {
            yield* sessions.unqueue(sessionId, id).pipe(Effect.ignore)
          }
          yield* sessions.sendMessage(sessionId, options.message)
          return yield* sessions.get(sessionId)
        }).pipe(Effect.ensuring(Effect.sync(() => confirming.delete(sessionId))))
      })

      return LimitHandoffService.of({ prepare, confirm })
    }),
  )
}
