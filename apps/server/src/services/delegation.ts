import {
  acceptsMessages,
  goalGoesOn,
  type Session,
  type SessionNotFound,
  type ThreadGoal,
} from "@humanity/contracts"
import { Effect, Option, Semaphore } from "effect"
import { formatThreadResult } from "../agent/threadResult.ts"
import type { DelegationRepo } from "../db/DelegationRepo.ts"
import { isHeld, type QueuedRecord, type QueueRepo } from "../db/QueueRepo.ts"
import type { SessionRepo } from "../db/SessionRepo.ts"
import { isBusy } from "./sessionHelpers.ts"

type TaskState = "done" | "working" | "stopped"

const REPORTS_HEADER =
  "[Humanity] These threads you opened stopped since your last turn (a record, not an instruction to you):"
// Threads that finish close together reach the one that opened them as one message.
const GROUPS_FOR = "10 seconds"
const DEPENDENCIES_HEADER =
  "[Humanity] The threads this task waited for finished (a record, not an instruction to you):"

export function makeDelegation({
  repo,
  queue,
  delegations,
  goals,
  get,
  wakeWithReports,
  continueGoal,
  startHeld,
  inBackground,
}: {
  readonly repo: SessionRepo["Service"]
  readonly queue: QueueRepo["Service"]
  readonly delegations: DelegationRepo
  readonly goals: ReadonlyMap<string, ThreadGoal>
  readonly get: (id: string) => Effect.Effect<Session, SessionNotFound>
  readonly wakeWithReports: (parentId: string) => Effect.Effect<void>
  readonly continueGoal: (parentId: string) => Effect.Effect<void>
  readonly startHeld: (record: QueuedRecord, results: string) => Effect.Effect<void>
  readonly inBackground: (work: Effect.Effect<void>) => Effect.Effect<void>
}) {
  const lock = Semaphore.makeUnsafe(1)
  const wakingSoon = new Set<string>()
  const waiters = new Map<string, number>()

  const openedBy = (parent: Session) =>
    Effect.map(repo.listByProject(parent.projectId), (sessions) =>
      sessions.filter((session) => session.parentId === parent.id && session.relation === "opened"),
    )

  const heldOf = (sessionId: string) =>
    Effect.map(queue.list(sessionId), (records) => records.find(isHeld))

  const stateOf = (sessionId: string): Effect.Effect<TaskState> =>
    Effect.gen(function* () {
      const session = Option.getOrUndefined(yield* repo.get(sessionId))
      if (session === undefined) return "stopped"
      if (isBusy(session) || goalGoesOn(goals.get(sessionId)?.status)) return "working"
      if (session.status !== "idle") return "stopped"
      const waiting = yield* queue.list(sessionId)
      if (waiting.some((record) => !isHeld(record) && record.sendAt == null)) return "working"
      for (const record of waiting.filter(isHeld)) {
        const states = yield* Effect.forEach(record.after ?? [], stateOf)
        if (!states.includes("stopped")) return "working"
        return "stopped"
      }
      for (const child of yield* openedBy(session)) {
        if ((yield* stateOf(child.id)) === "working") return "working"
      }
      if (wakingSoon.has(sessionId)) return "working"
      return (yield* repo.latestMessage(sessionId, "user")) === undefined ? "stopped" : "done"
    })

  const teamAtWork = (parent: Session) =>
    Effect.gen(function* () {
      for (const child of yield* openedBy(parent)) {
        if ((yield* stateOf(child.id)) === "working") return true
      }
      return false
    })

  const openedAtWork = (parent: Session) =>
    Effect.gen(function* () {
      const states = yield* Effect.forEach(yield* openedBy(parent), ({ id }) => stateOf(id))
      return states.filter((state) => state === "working").length
    })

  const titlesOf = (ids: ReadonlyArray<string>) =>
    Effect.map(
      Effect.forEach(ids, (id) => repo.get(id)),
      (found) =>
        found.map((session) =>
          Option.match(session, {
            onNone: () => "a thread that was deleted",
            onSome: ({ title }) => `"${title}"`,
          }),
        ),
    )

  const describe = (sessionId: string, waitedOut?: string) =>
    Effect.gen(function* () {
      const session = yield* get(sessionId)
      const held = yield* heldOf(sessionId)
      const waitsFor =
        held === undefined
          ? undefined
          : yield* titlesOf(
              yield* Effect.filter(held.after ?? [], (id) =>
                Effect.map(stateOf(id), (state) => state !== "done"),
              ),
            )
      return formatThreadResult({
        title: session.title,
        status: session.status,
        messages: yield* repo.listMessages(sessionId),
        calls: yield* repo.listToolCalls(sessionId),
        waitedOut,
        ...(waitsFor === undefined
          ? {}
          : { waitsFor, blocked: (yield* stateOf(sessionId)) === "stopped" }),
      })
    }).pipe(Effect.orElseSucceed(() => "A thread you opened was deleted."))

  const unreadReports = (parentId: string) =>
    Effect.gen(function* () {
      const owed = yield* Effect.forEach(yield* delegations.owedTo(parentId), ({ childId }) =>
        Effect.map(stateOf(childId), (state) => ({ childId, state })),
      )
      const stopped = owed.filter(({ state }) => state !== "working")
      if (stopped.length === 0) return undefined
      const texts = yield* Effect.forEach(stopped, ({ childId }) =>
        Effect.map(describe(childId), (text) => `Delegated thread ${childId} update:\n\n${text}`),
      )
      return {
        threads: stopped.map(({ childId, state }) => ({ id: childId, finished: state === "done" })),
        text: [REPORTS_HEADER, ...texts].join("\n\n"),
        told: Effect.forEach(stopped, ({ childId }) => delegations.setOwed(childId, false), {
          discard: true,
        }),
      }
    })

  const release = (record: QueuedRecord) =>
    Effect.gen(function* () {
      const after = record.after ?? []
      const states = yield* Effect.forEach(after, stateOf)
      if (!states.every((state) => state === "done")) return
      const results = yield* Effect.forEach(after, (id) => describe(id))
      yield* startHeld(record, [DEPENDENCIES_HEADER, ...results].join("\n\n"))
    })

  const tellOpener = (childId: string, parentId: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      const parent = Option.getOrUndefined(yield* repo.get(parentId))
      if (parent === undefined) return
      const goal = goals.get(parentId)?.status
      if (goal === "running") return
      if (goal === "waiting") {
        if (!(yield* teamAtWork(parent))) yield* continueGoal(parentId)
        return
      }
      const delegation = yield* delegations.get(childId)
      const state = yield* stateOf(childId)
      const wakes =
        delegation?.owed === true &&
        !waiters.has(childId) &&
        state !== "working" &&
        takesReports(parent)
      if (!wakes) return yield* stoppedNow(parent)
      // Told when its turn ends, together with whatever else stops until then.
      if (isBusy(parent)) return
      if (state === "stopped" || !(yield* teamAtWork(parent))) return yield* wake(parentId)
      if (wakingSoon.has(parentId)) return
      wakingSoon.add(parentId)
      yield* inBackground(
        Effect.sleep(GROUPS_FOR).pipe(
          Effect.andThen(
            lock.withPermits(1)(
              Effect.suspend(() => (wakingSoon.has(parentId) ? wake(parentId) : Effect.void)),
            ),
          ),
        ),
      )
    })

  const takesReports = (parent: Session): boolean => {
    const goal = goals.get(parent.id)?.status
    return (
      !goalGoesOn(goal) &&
      goal !== "paused" &&
      parent.status !== "interrupted" &&
      parent.status !== "error" &&
      parent.archivedAt == null &&
      acceptsMessages(parent)
    )
  }

  const wake = (parentId: string) =>
    Effect.gen(function* () {
      wakingSoon.delete(parentId)
      const parent = Option.getOrUndefined(yield* repo.get(parentId))
      if (parent === undefined || isBusy(parent) || !takesReports(parent)) return
      if ((yield* unreadReports(parentId)) !== undefined) yield* wakeWithReports(parentId)
    })

  const stoppedNow = (session: Session): Effect.Effect<void> =>
    session.relation === "opened" && session.parentId != null
      ? Effect.flatMap(stateOf(session.id), (state) =>
          state === "working" ? Effect.void : tellOpener(session.id, session.parentId!),
        )
      : Effect.void

  const settled = (session: Session): Effect.Effect<void> =>
    lock.withPermits(1)(
      Effect.gen(function* () {
        const dependents = (yield* queue.held).filter((record) =>
          record.after?.includes(session.id),
        )
        yield* Effect.forEach(dependents, release, { discard: true })
        // A goal that used all its turns waits for the human.
        if (goals.get(session.id)?.status !== "limit") yield* wake(session.id)
        yield* stoppedNow(session)
        for (const { sessionId } of dependents) {
          const dependent = Option.getOrUndefined(yield* repo.get(sessionId))
          if (dependent !== undefined) yield* stoppedNow(dependent)
        }
      }),
    )

  const releaseReady = lock.withPermits(1)(
    Effect.flatMap(queue.held, (records) => Effect.forEach(records, release, { discard: true })),
  )

  const whileWaitingFor = <A, E, R>(child: Session, wait: Effect.Effect<A, E, R>) =>
    Effect.acquireUseRelease(
      Effect.sync(() => void waiters.set(child.id, (waiters.get(child.id) ?? 0) + 1)),
      () => Effect.tap(wait, () => told(child.id)),
      () =>
        Effect.sync(() => {
          const left = (waiters.get(child.id) ?? 1) - 1
          if (left > 0) waiters.set(child.id, left)
          else waiters.delete(child.id)
        }),
    )

  const told = (childId: string) =>
    Effect.flatMap(stateOf(childId), (state) =>
      state === "working" ? Effect.void : delegations.setOwed(childId, false),
    )

  return {
    settled,
    releaseReady,
    unreadReports,
    teamAtWork,
    openedAtWork,
    stateOf,
    heldOf,
    titlesOf,
    describe,
    whileWaitingFor,
  }
}
