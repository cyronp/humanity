import type { Session } from "@humanity/contracts"
import { useNoticedStuck } from "@/features/session/stuckRuns"
import {
  approvalSession,
  usePendingApprovals,
  useThreadTelemetry,
} from "@/features/telemetry/atoms"
import { useNow } from "@/lib/elapsed"
import { threadNow } from "./threadNow.ts"

export const useThreadNow = (session: Session) => {
  const telemetry = useNoticedStuck(useThreadTelemetry(session.id))
  const requests = usePendingApprovals().filter(
    (approval) => approvalSession(approval) === session.id,
  )
  const at = useNow(telemetry?.stopped?._tag === "limit" ? 30_000 : 3_600_000)
  return { telemetry, requests, line: threadNow(session, telemetry, requests, new Date(at)) }
}
