import { attentionLevel, type Session, type ThreadTelemetry } from "@humanity/contracts"
import { modPressed, type ShortcutKey } from "@/lib/shortcuts"

export type TelemetryById = ReadonlyMap<string, ThreadTelemetry>

const urgency = (session: Session): number =>
  session.status === "waiting_for_human" ? 0 : session.status === "error" ? 1 : 2

const updated = (session: Session) => Date.parse(session.updatedAt)

export const needsYou = (session: Session, telemetry: TelemetryById): boolean =>
  attentionLevel(session, telemetry.get(session.id)) === "needs-you"

export const threadsNeedingYou = (
  sessions: ReadonlyArray<Session>,
  telemetry: TelemetryById,
): ReadonlyArray<Session> =>
  sessions
    .filter((session) => needsYou(session, telemetry))
    .toSorted(
      (a, b) =>
        urgency(a) - urgency(b) || updated(a) - updated(b) || String(a.id).localeCompare(b.id),
    )

const unreadFirst = (a: Session, b: Session) =>
  Number(b.unreadAt != null) - Number(a.unreadAt != null)

export const threadsToReview = (
  sessions: ReadonlyArray<Session>,
  telemetry: TelemetryById,
): ReadonlyArray<Session> =>
  sessions
    .filter((session) => attentionLevel(session, telemetry.get(session.id)) === "review")
    .toSorted((a, b) => unreadFirst(a, b) || updated(b) - updated(a))

const unreadThreads = (
  sessions: ReadonlyArray<Session>,
  telemetry: TelemetryById,
): ReadonlyArray<Session> =>
  sessions
    .filter(
      (session) =>
        session.unreadAt != null &&
        session.archivedAt == null &&
        attentionLevel(session, telemetry.get(session.id)) === "recent",
    )
    .toSorted((a, b) => updated(b) - updated(a))

export type NextReason = "needs-you" | "review" | "unread"

export const threadsFor = (
  reason: NextReason,
  sessions: ReadonlyArray<Session>,
  telemetry: TelemetryById,
): ReadonlyArray<Session> =>
  reason === "needs-you"
    ? threadsNeedingYou(sessions, telemetry)
    : reason === "review"
      ? threadsToReview(sessions, telemetry)
      : unreadThreads(sessions, telemetry)

export interface NextThread {
  readonly reason: NextReason
  readonly session: Session
}

const REASONS: ReadonlyArray<NextReason> = ["needs-you", "review", "unread"]

const afterThat = (
  queue: ReadonlyArray<Session>,
  currentId: string | undefined,
): Session | undefined => {
  const at = queue.findIndex((session) => session.id === currentId)
  const next = queue[(at + 1) % queue.length]
  return next?.id === currentId ? undefined : next
}

export const nextThread = (
  sessions: ReadonlyArray<Session>,
  telemetry: TelemetryById,
  currentId: string | undefined,
): NextThread | undefined => {
  for (const reason of REASONS) {
    const session = afterThat(threadsFor(reason, sessions, telemetry), currentId)
    if (session !== undefined) return { reason, session }
  }
  return undefined
}

export const isNextThreadShortcut = (event: ShortcutKey, mac: boolean): boolean => {
  return (
    modPressed(event, mac) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "j"
  )
}
