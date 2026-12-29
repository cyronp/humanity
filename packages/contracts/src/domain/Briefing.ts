import { Schema } from "effect"
import { ProjectId } from "./Project.ts"
import { SessionId } from "./Session.ts"

export const BRIEFING_KINDS = ["waiting", "failed", "checks", "pull_request", "completed"] as const
export const BriefingKind = Schema.Literals(BRIEFING_KINDS)
export type BriefingKind = typeof BriefingKind.Type

export const BriefingEntry = Schema.Struct({
  id: Schema.String,
  kind: BriefingKind,
  sessionId: SessionId,
  projectId: ProjectId,
  threadTitle: Schema.String,
  text: Schema.String,
  messageId: Schema.NullOr(Schema.String),
  at: Schema.String,
  /** It still needs an answer, so reading the briefing does not put it away. */
  unresolved: Schema.Boolean,
})
export type BriefingEntry = typeof BriefingEntry.Type

export const Briefing = Schema.Struct({
  acknowledgedAt: Schema.NullOr(Schema.String),
  entries: Schema.Array(BriefingEntry),
})
export type Briefing = typeof Briefing.Type

export const BRIEFING_LIMIT = 200

/** The latest word on each thread and subject, newest first, without what was read before. */
export const briefingEntries = (
  entries: ReadonlyArray<BriefingEntry>,
  acknowledgedAt: string | null,
): ReadonlyArray<BriefingEntry> => {
  const latest = new Map<string, BriefingEntry>()
  for (const entry of entries.toSorted((a, b) => a.at.localeCompare(b.at))) {
    if (!entry.unresolved && acknowledgedAt !== null && entry.at <= acknowledgedAt) continue
    const turn = entry.kind === "completed" || entry.kind === "failed"
    const key = entry.unresolved ? entry.id : `${entry.sessionId}:${turn ? "turn" : entry.kind}`
    latest.set(key, entry)
  }
  return [...latest.values()]
    .toSorted((a, b) => Number(b.unresolved) - Number(a.unresolved) || b.at.localeCompare(a.at))
    .slice(0, BRIEFING_LIMIT)
}
