import { type BriefingEntry, groupBy, type ProjectId, type Session } from "@humanity/contracts"

export const groupByProject = (
  entries: ReadonlyArray<BriefingEntry>,
): ReadonlyArray<{
  readonly projectId: ProjectId
  readonly entries: ReadonlyArray<BriefingEntry>
}> =>
  [...groupBy(entries, (entry) => entry.projectId)].map(([projectId, own]) => ({
    projectId,
    entries: own,
  }))

/** Changes when a thread starts, stops or waits, which is when the briefing may say more. */
export const sessionPulse = (sessions: ReadonlyArray<Session>): string =>
  sessions.map((session) => `${session.id}:${session.status}`).join(" ")
