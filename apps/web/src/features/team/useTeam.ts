import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useMemo } from "react"
import { allSessionsAtom } from "@/features/session/atoms"
import { useAllTelemetry, usePendingApprovals } from "@/features/telemetry/atoms"
import { type Member, teamOf } from "./team.ts"

const NOBODY: ReadonlyArray<Member> = []

export const useTeam = (leadId: string): ReadonlyArray<Member> => {
  const sessions = useAtomValue(allSessionsAtom)
  const telemetry = useAllTelemetry()
  const approvals = usePendingApprovals()
  const all = AsyncResult.isSuccess(sessions) ? sessions.value : undefined
  return useMemo(
    () => (all === undefined ? NOBODY : teamOf(leadId, all, telemetry, approvals)),
    [all, approvals, leadId, telemetry],
  )
}
