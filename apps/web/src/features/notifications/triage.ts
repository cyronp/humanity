import type { BriefingEntry, ProjectId, SessionId } from "@humanity/contracts"
import type { UiPreferences } from "@/lib/uiPreferences"
import type { NotificationKind, ThreadNotification } from "./notify.ts"

export const UPDATE_FILTERS = ["needs-me", "failures", "all"] as const
export type UpdateFilter = (typeof UPDATE_FILTERS)[number]

export const FILTER_LABELS: Readonly<Record<UpdateFilter, string>> = {
  "needs-me": "Needs me",
  failures: "Failures",
  all: "All updates",
}

export const filterEntries = (
  entries: ReadonlyArray<BriefingEntry>,
  filter: UpdateFilter,
): ReadonlyArray<BriefingEntry> =>
  filter === "all"
    ? entries
    : entries.filter((entry) =>
        filter === "needs-me" ? entry.unresolved : entry.kind === "failed" || isFailedCheck(entry),
      )

const isFailedCheck = (entry: BriefingEntry) =>
  (entry.kind === "checks" || entry.kind === "pull_request") &&
  /\bfail|timed out|conflict/i.test(entry.text)

type NotifyFlags = Pick<
  UiPreferences,
  "notifyWaiting" | "notifyFinished" | "notifyFailed" | "notifyChecks"
>

export type NotifyLevel = UpdateFilter | "off" | "custom"

/** What each choice turns on. Failures come with what waits for the human, which is as urgent. */
export const LEVEL_FLAGS: Readonly<Record<Exclude<NotifyLevel, "custom">, NotifyFlags>> = {
  off: { notifyWaiting: false, notifyFailed: false, notifyChecks: false, notifyFinished: false },
  "needs-me": {
    notifyWaiting: true,
    notifyFailed: false,
    notifyChecks: false,
    notifyFinished: false,
  },
  failures: { notifyWaiting: true, notifyFailed: true, notifyChecks: true, notifyFinished: false },
  all: { notifyWaiting: true, notifyFailed: true, notifyChecks: true, notifyFinished: true },
}

export const notifyLevelOf = (flags: NotifyFlags): NotifyLevel =>
  (["off", ...UPDATE_FILTERS] as const).find((level) => {
    const wanted = LEVEL_FLAGS[level]
    return (Object.keys(wanted) as ReadonlyArray<keyof NotifyFlags>).every(
      (key) => wanted[key] === flags[key],
    )
  }) ?? "custom"

const minutesOf = (clock: string): number => {
  const [hours = 0, minutes = 0] = clock.split(":").map(Number)
  return hours * 60 + minutes
}

/** Whether desktop notifications and the sound rest now. The range may pass midnight. */
export const inQuietHours = (
  preferences: Pick<UiPreferences, "quietHours" | "quietFrom" | "quietTo">,
  now: Date,
): boolean => {
  if (!preferences.quietHours) return false
  const at = now.getHours() * 60 + now.getMinutes()
  const from = minutesOf(preferences.quietFrom)
  const to = minutesOf(preferences.quietTo)
  return from <= to ? at >= from && at < to : at >= from || at < to
}

export interface PendingNotification extends ThreadNotification {
  readonly sessionId: SessionId
  readonly projectId: ProjectId
}

const URGENCY: Readonly<Record<NotificationKind, number>> = {
  waiting: 0,
  failed: 1,
  checks: 2,
  finished: 3,
}

const COUNTED: Readonly<Record<NotificationKind, (count: number) => string>> = {
  waiting: (count) => `${count} ${count === 1 ? "waits" : "wait"} for you`,
  failed: (count) => `${count} stopped on an error`,
  checks: (count) => `${count} with failing checks`,
  finished: (count) => `${count} finished`,
}

export interface BurstNotification {
  readonly title: string
  readonly body: string
  readonly tag: string
  /** The one a click goes to. */
  readonly target: PendingNotification
  /** Several requests wait, so a click opens the approval inbox. */
  readonly opensInbox: boolean
}

/** One notification for everything that happened together, about the most urgent of it. */
export const foldBurst = (
  events: ReadonlyArray<PendingNotification>,
): BurstNotification | undefined => {
  const latest = new Map<string, PendingNotification>()
  for (const event of events) {
    const known = latest.get(event.sessionId)
    if (known === undefined || URGENCY[event.kind] <= URGENCY[known.kind]) {
      latest.set(event.sessionId, event)
    }
  }
  const threads = [...latest.values()].toSorted((a, b) => URGENCY[a.kind] - URGENCY[b.kind])
  const [first] = threads
  if (first === undefined) return undefined
  if (threads.length === 1) {
    return {
      title: first.title,
      body: first.body,
      tag: `humanity-${first.sessionId}`,
      target: first,
      opensInbox: false,
    }
  }
  const kinds = (Object.keys(URGENCY) as ReadonlyArray<NotificationKind>)
    .map((kind) => ({ kind, count: threads.filter((each) => each.kind === kind).length }))
    .filter(({ count }) => count > 0)
  return {
    title: `News from ${threads.length} threads`,
    body: `${kinds.map(({ kind, count }) => COUNTED[kind](count)).join(", ")}.`,
    tag: "humanity-burst",
    target: first,
    opensInbox: threads.filter((each) => each.kind === "waiting").length > 1,
  }
}
