import type { Session, ThreadTelemetry } from "@humanity/contracts"
import { threadsNeedingYou } from "@/features/attention/nextThread"
import { isArchived } from "@/features/sidebar/threadFilter"

export interface Briefing {
  readonly needsYou: ReadonlyArray<Session>
  readonly working: ReadonlyArray<Session>
  readonly ready: ReadonlyArray<Session>
}

const newestFirst = (a: Session, b: Session) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)

const unreadFirst = (a: Session, b: Session) =>
  Number(b.unreadAt != null) - Number(a.unreadAt != null)

const hasWorkToReview = (telemetry: ThreadTelemetry | undefined): boolean => {
  if (telemetry === undefined) return false
  const { pullRequest, diff } = telemetry
  if (pullRequest != null) return pullRequest.state === "open" || pullRequest.state === "draft"
  return (diff?.files ?? 0) > 0
}

export const briefingOf = (
  sessions: ReadonlyArray<Session>,
  telemetry: ReadonlyMap<string, ThreadTelemetry>,
): Briefing => ({
  needsYou: threadsNeedingYou(sessions),
  working: sessions.filter((session) => session.status === "running").toSorted(newestFirst),
  ready: sessions
    .filter(
      (session) =>
        session.status === "idle" &&
        !isArchived(session) &&
        hasWorkToReview(telemetry.get(session.id)),
    )
    .toSorted((a, b) => unreadFirst(a, b) || newestFirst(a, b)),
})

export const isQuiet = ({ needsYou, working, ready }: Briefing): boolean =>
  needsYou.length + working.length + ready.length === 0
