import type { Approval, ThreadTelemetry } from "@humanity/contracts"
import { useAtomValue } from "@effect/atom-react"
import { Effect, Schedule, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { useMemo } from "react"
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

const EMPTY_TELEMETRY: ReadonlyArray<ThreadTelemetry> = []
const EMPTY_APPROVALS: ReadonlyArray<Approval> = []

export const useAllTelemetry = (): ReadonlyMap<string, ThreadTelemetry> => {
  const result = useAtomValue(telemetryAtom)
  const list = AsyncResult.isSuccess(result) ? result.value : EMPTY_TELEMETRY
  return useMemo(() => new Map(list.map((entry) => [entry.sessionId, entry])), [list])
}

export const useThreadTelemetry = (sessionId: string): ThreadTelemetry | undefined =>
  useAllTelemetry().get(sessionId)

export const usePendingApprovals = (): ReadonlyArray<Approval> => {
  const result = useAtomValue(pendingApprovalsAtom)
  return AsyncResult.isSuccess(result) ? result.value : EMPTY_APPROVALS
}

export const approvalSession = (approval: Approval): string =>
  approval._tag === "change" ? approval.change.sessionId : approval.confirmation.sessionId

export const approvalKey = (approval: Approval): string =>
  approval._tag === "change" ? approval.change.id : approval.confirmation.id
