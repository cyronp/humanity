import type { BreakReport, ChecksOutcome, ReplayPage, ReplayRevision } from "@humanity/contracts"

export const revisionName = (revision: ReplayRevision): string =>
  `${revision.latest ? "Now" : revision.kind === "before_message" ? "Before" : "After"}: ${
    revision.label.length > 60 ? `${revision.label.slice(0, 59)}…` : revision.label
  }`

export const outcomeName = (outcome: ChecksOutcome | null): string =>
  outcome === null
    ? "could not run"
    : { passed: "passed", failed: "failed", timeout: "timed out", untracked: "untracked" }[outcome]

/** What is known of the change that broke a check, and how sure it is. */
export const breakSummary = (
  { interval, investigation }: BreakReport,
  revisions: ReadonlyArray<ReplayRevision>,
): string => {
  const nameOf = (id: string) => {
    const revision = revisions.find((each) => each.id === id)
    return revision === undefined ? "a state that is gone" : `“${revisionName(revision)}”`
  }
  if (
    investigation !== null &&
    investigation.lastPass !== null &&
    investigation.firstFail !== null
  ) {
    const where = `It passes on ${nameOf(investigation.lastPass)} and fails on ${nameOf(investigation.firstFail)}.`
    return investigation.conclusive
      ? `${where} Both were run again here, with no kept state between them.`
      : `${where} The change is somewhere between them.`
  }
  switch (interval._tag) {
    case "NoFailure":
      return "It has not failed in this thread."
    case "NoPass":
      return `It failed on ${nameOf(interval.firstFail)}, and never passed before that here. The cause may be older than this thread.`
    case "Interval":
      return [
        `It last passed on ${nameOf(interval.lastPass)} and first failed on ${nameOf(interval.firstFail)}.`,
        interval.between.length === 0
          ? "No state was kept between them."
          : `${interval.between.length} kept ${interval.between.length === 1 ? "state lies" : "states lie"} between them, not tested yet.`,
        ...(interval.inconsistent
          ? ["The same files both passed and failed, so the edits may not be the cause."]
          : []),
      ].join(" ")
  }
}

/** The newest page, with the earlier entries that were already read before it. */
export const joinPages = (known: ReplayPage | undefined, next: ReplayPage): ReplayPage => {
  const start = next.entries[0]?.id
  const at = known?.entries.findIndex((entry) => entry.id === start) ?? -1
  if (known === undefined || at <= 0) return next
  return {
    ...next,
    before: known.before,
    entries: [...known.entries.slice(0, at), ...next.entries],
  }
}
