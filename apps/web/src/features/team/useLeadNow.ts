import type { Session } from "@humanity/contracts"
import { useThreadNow } from "@/features/sidebar/useThreadNow"
import { useAllTelemetry } from "@/features/telemetry/atoms"
import { leadLine } from "./team.ts"
import { useTeam } from "./useTeam.ts"

/** What a thread does now, with what its team needs when it leads one. */
export const useLeadNow = (session: Session) => {
  const now = useThreadNow(session)
  const team = useTeam(session.id)
  const all = useAllTelemetry()
  return team.length === 0 ? now : { ...now, line: leadLine(session, now.line, team, all) }
}
