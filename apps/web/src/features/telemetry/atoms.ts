import type { Approval, ThreadTelemetry } from "@humanity/contracts"
import { useAtomValue } from "@effect/atom-react"
import { Effect, Schedule, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { HumanityClient } from "@/lib/rpc"

export const telemetryAtom = HumanityClient.runtime
  .atom(() =>
    Stream.unwrap(
      HumanityClient.use((client) => Effect.succeed(client("Sessions.watchTelemetry", undefined))),
    ).pipe(Stream.retry(Schedule.spaced("1 second"))),
  )
  .pipe(Atom.keepAlive)

export const pendingApprovalsAtom = HumanityClient.runtime
  .atom(() =>
    Stream.unwrap(
      HumanityClient.use((client) => Effect.succeed(client("Approvals.watchPending", undefined))),
    ).pipe(Stream.retry(Schedule.spaced("1 second"))),
  )
  .pipe(Atom.keepAlive)

const EMPTY_TELEMETRY_MAP: ReadonlyMap<string, ThreadTelemetry> = new Map()
const EMPTY_APPROVALS: ReadonlyArray<Approval> = []

const sameDiff = (a: ThreadTelemetry["diff"], b: ThreadTelemetry["diff"]): boolean => {
  if (a === b) return true
  if (a === null || b === null) return false
  if (
    a.files !== b.files ||
    a.additions !== b.additions ||
    a.deletions !== b.deletions ||
    a.paths.length !== b.paths.length
  ) {
    return false
  }
  for (let i = 0; i < a.paths.length; i++) {
    if (a.paths[i] !== b.paths[i]) return false
  }
  return true
}

const sameToReview = (a: ThreadTelemetry["toReview"], b: ThreadTelemetry["toReview"]): boolean => {
  if (a === b) return true
  if (a === null || b === null) return false
  return (
    a.files === b.files &&
    a.additions === b.additions &&
    a.deletions === b.deletions &&
    a.commits === b.commits
  )
}

const samePr = (a: ThreadTelemetry["pullRequest"], b: ThreadTelemetry["pullRequest"]): boolean => {
  if (a === b) return true
  if (a === null || b === null) return false
  return (
    a.number === b.number &&
    a.state === b.state &&
    a.ci === b.ci &&
    a.own === b.own &&
    a.mergesWhenReady === b.mergesWhenReady &&
    a.watchedUntil === b.watchedUntil &&
    a.forge === b.forge
  )
}

const sameProgress = (a: ThreadTelemetry["progress"], b: ThreadTelemetry["progress"]): boolean =>
  a === b ||
  (a !== null && b !== null && a.done === b.done && a.total === b.total && a.step === b.step)

const sameStuck = (a: ThreadTelemetry["stuck"], b: ThreadTelemetry["stuck"]): boolean =>
  a === b || (a !== null && b !== null && a.key === b.key && a.count === b.count)

const sameStop = (a: ThreadTelemetry["stopped"], b: ThreadTelemetry["stopped"]): boolean => {
  if (a === b) return true
  if (a === null || b === null || a._tag !== b._tag) return false
  return (
    a._tag !== "limit" ||
    b._tag !== "limit" ||
    (a.resetsAt === b.resetsAt && a.goesOnAt === b.goesOnAt)
  )
}

export const sameTelemetry = (a: ThreadTelemetry, b: ThreadTelemetry): boolean =>
  a === b ||
  (a.sessionId === b.sessionId &&
    a.pending === b.pending &&
    a.activity === b.activity &&
    a.backgroundAgents === b.backgroundAgents &&
    sameProgress(a.progress, b.progress) &&
    sameStuck(a.stuck, b.stuck) &&
    sameStop(a.stopped, b.stopped) &&
    sameDiff(a.diff, b.diff) &&
    sameToReview(a.toReview, b.toReview) &&
    samePr(a.pullRequest, b.pullRequest))

let previousTelemetryMap: ReadonlyMap<string, ThreadTelemetry> = EMPTY_TELEMETRY_MAP

export const telemetryMapAtom = Atom.map(
  telemetryAtom,
  (result): ReadonlyMap<string, ThreadTelemetry> => {
    if (!AsyncResult.isSuccess(result)) return EMPTY_TELEMETRY_MAP
    const list = result.value
    if (list.length === 0) {
      previousTelemetryMap = EMPTY_TELEMETRY_MAP
      return EMPTY_TELEMETRY_MAP
    }
    const next = new Map<string, ThreadTelemetry>()
    let changed = list.length !== previousTelemetryMap.size
    for (let i = 0; i < list.length; i++) {
      const entry = list[i]!
      const prev = previousTelemetryMap.get(entry.sessionId)
      if (prev !== undefined && sameTelemetry(prev, entry)) {
        next.set(entry.sessionId, prev)
      } else {
        next.set(entry.sessionId, entry)
        changed = true
      }
    }
    if (!changed) return previousTelemetryMap
    previousTelemetryMap = next
    return next
  },
).pipe(Atom.keepAlive)

const threadTelemetryAtom = Atom.family((sessionId: string) =>
  Atom.map(telemetryMapAtom, (map) => map.get(sessionId)),
)

export const useAllTelemetry = (): ReadonlyMap<string, ThreadTelemetry> =>
  useAtomValue(telemetryMapAtom)

export const useThreadTelemetry = (sessionId: string): ThreadTelemetry | undefined =>
  useAtomValue(threadTelemetryAtom(sessionId))

export const usePendingApprovals = (): ReadonlyArray<Approval> => {
  const result = useAtomValue(pendingApprovalsAtom)
  return AsyncResult.isSuccess(result) ? result.value : EMPTY_APPROVALS
}

export const approvalSession = (approval: Approval): string =>
  approval._tag === "change" ? approval.change.sessionId : approval.confirmation.sessionId

export const approvalKey = (approval: Approval): string =>
  approval._tag === "change" ? approval.change.id : approval.confirmation.id
