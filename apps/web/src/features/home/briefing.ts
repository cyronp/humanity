import { attentionLevel, type Session } from "@humanity/contracts"
import {
  type TelemetryById,
  threadsNeedingYou,
  threadsToReview,
} from "@/features/attention/nextThread"

export interface Briefing {
  readonly needsYou: ReadonlyArray<Session>
  readonly working: ReadonlyArray<Session>
  readonly ready: ReadonlyArray<Session>
}

export const briefingOf = (
  sessions: ReadonlyArray<Session>,
  telemetry: TelemetryById,
): Briefing => ({
  needsYou: threadsNeedingYou(sessions, telemetry),
  working: sessions
    .filter((session) => attentionLevel(session, telemetry.get(session.id)) === "working")
    .toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
  ready: threadsToReview(sessions, telemetry),
})
