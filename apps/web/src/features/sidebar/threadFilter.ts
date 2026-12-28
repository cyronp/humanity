import {
  AgentProvider,
  type AttentionLevel,
  attentionLevel,
  type MessageHit,
  type Project,
  type Session,
  type SessionStatus,
} from "@humanity/contracts"
import { type TelemetryById, threadsNeedingYou } from "@/features/attention/nextThread"
import { readStoredJson, writeStoredJson } from "@/lib/storage"

export type ThreadOrder = "newest" | "oldest"

const GROUPINGS = ["attention", "project", "status", "none"] as const

export type ThreadGrouping = (typeof GROUPINGS)[number]

export const isGrouping = (value: unknown): value is ThreadGrouping =>
  GROUPINGS.some((grouping) => grouping === value)

export interface ThreadFilter {
  readonly projectIds: ReadonlyArray<string>
  readonly providers: ReadonlyArray<AgentProvider>
  readonly statuses: ReadonlyArray<SessionStatus>
  readonly order: ThreadOrder
  readonly groupBy: ThreadGrouping
}

export const STATUS_OPTIONS: ReadonlyArray<{
  readonly value: SessionStatus
  readonly label: string
}> = [
  { value: "waiting_for_human", label: "Waiting for you" },
  { value: "running", label: "Running" },
  { value: "idle", label: "Idle" },
  { value: "interrupted", label: "Interrupted" },
  { value: "error", label: "Stopped with an error" },
  { value: "ended", label: "Ended" },
]

export const DEFAULT_THREAD_FILTER: ThreadFilter = {
  projectIds: [],
  providers: [],
  statuses: ["waiting_for_human", "running", "idle", "interrupted", "error"],
  order: "newest",
  groupBy: "attention",
}

export interface Thread {
  readonly session: Session
  readonly project: Project
}

const sameMembers = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
  a.length === b.length && a.every((item) => b.includes(item))

export const isDefaultFilter = (filter: ThreadFilter): boolean =>
  filter.projectIds.length === 0 &&
  filter.providers.length === 0 &&
  sameMembers(filter.statuses, DEFAULT_THREAD_FILTER.statuses) &&
  filter.order === DEFAULT_THREAD_FILTER.order &&
  filter.groupBy === DEFAULT_THREAD_FILTER.groupBy

export const isArchived = (session: Session): boolean =>
  session.archivedAt != null &&
  session.status !== "ended" &&
  session.status !== "waiting_for_human" &&
  session.status !== "error"

export const isPinned = (session: Session): boolean =>
  session.pinnedAt != null && session.status !== "ended"

export type MessageMatches = ReadonlyMap<string, MessageHit>

const NO_MATCHES: MessageMatches = new Map()

export const firstHitPerThread = (hits: ReadonlyArray<MessageHit>): MessageMatches => {
  const matches = new Map<string, MessageHit>()
  for (const hit of hits) if (!matches.has(hit.sessionId)) matches.set(hit.sessionId, hit)
  return matches
}

export const matchesQuery = (thread: Thread, query: string) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const haystack = [thread.session.title, thread.project.name, thread.session.branch]
    .join("\n")
    .toLowerCase()
  return words.every((word) => haystack.includes(word))
}

const narrowsTo = (
  threads: ReadonlyArray<Thread>,
  query: string,
  filter: Pick<ThreadFilter, "projectIds" | "providers">,
  messages: MessageMatches,
) => {
  const projectIds = filter.projectIds.filter((id) =>
    threads.some((thread) => thread.project.id === id),
  )
  return (thread: Thread) =>
    (projectIds.length === 0 || projectIds.includes(thread.project.id)) &&
    (filter.providers.length === 0 || filter.providers.includes(thread.session.provider)) &&
    (matchesQuery(thread, query) || messages.has(thread.session.id))
}

const byUpdated = (sign: number) => (a: Thread, b: Thread) =>
  sign * (Date.parse(a.session.updatedAt) - Date.parse(b.session.updatedAt))

export const selectThreads = (
  threads: ReadonlyArray<Thread>,
  query: string,
  filter: ThreadFilter,
  messages: MessageMatches = NO_MATCHES,
): ReadonlyArray<Thread> => {
  const narrows = narrowsTo(threads, query, filter, messages)
  return threads
    .filter(
      (thread) =>
        filter.statuses.includes(thread.session.status) &&
        !isArchived(thread.session) &&
        narrows(thread),
    )
    .toSorted(byUpdated(filter.order === "newest" ? -1 : 1))
}

export const selectHistory = (
  threads: ReadonlyArray<Thread>,
  query: string,
  filter: ThreadFilter,
  messages: MessageMatches = NO_MATCHES,
): ReadonlyArray<Thread> => {
  const narrows = narrowsTo(threads, query, filter, messages)
  return threads
    .filter(
      (thread) =>
        (thread.session.status === "ended" || isArchived(thread.session)) && narrows(thread),
    )
    .toSorted(byUpdated(-1))
}

export interface ThreadSection {
  readonly key: string
  readonly label: string | undefined
  readonly threads: ReadonlyArray<Thread>
}

const ATTENTION_SECTIONS: ReadonlyArray<{
  readonly level: AttentionLevel
  readonly label: string
}> = [
  { level: "needs-you", label: "Needs you" },
  { level: "review", label: "To review" },
  { level: "working", label: "Working" },
  { level: "recent", label: "Recent" },
]

const FAMILY_ORDER: ReadonlyArray<AttentionLevel> = ["needs-you", "working", "review", "recent"]

const attentionKey = (level: AttentionLevel): string => `attention:${level}`

export const NEEDS_YOU_KEY = attentionKey("needs-you")
export const REVIEW_KEY = attentionKey("review")
export const WORKING_KEY = attentionKey("working")
export const RECENT_KEY = attentionKey("recent")

const familyHead = (thread: Thread, byId: ReadonlyMap<string, Thread>): string => {
  const seen = new Set<string>()
  let head = thread.session
  while (!seen.has(head.id)) {
    seen.add(head.id)
    const parent = head.parentId == null ? undefined : byId.get(head.parentId)
    if (parent === undefined) break
    head = parent.session
  }
  return head.id
}

export const attentionSections = (
  threads: ReadonlyArray<Thread>,
  telemetry: TelemetryById,
): ReadonlyArray<ThreadSection> => {
  const byId = new Map(threads.map((thread) => [thread.session.id as string, thread]))
  const families = new Map<string, Set<AttentionLevel>>()
  const headOf = new Map<string, string>()
  for (const thread of threads) {
    const head = familyHead(thread, byId)
    headOf.set(thread.session.id, head)
    const level = attentionLevel(thread.session, telemetry.get(thread.session.id))
    families.set(head, (families.get(head) ?? new Set()).add(level))
  }
  const familyLevel = (thread: Thread): AttentionLevel => {
    const levels = families.get(headOf.get(thread.session.id) ?? "")
    return FAMILY_ORDER.find((level) => levels?.has(level)) ?? "recent"
  }
  const queue = threadsNeedingYou(
    threads.map((thread) => thread.session),
    telemetry,
  ).map(({ id }) => id)
  const turn = (thread: Thread) => {
    const at = queue.indexOf(thread.session.id)
    return at === -1 ? queue.length : at
  }
  return ATTENTION_SECTIONS.flatMap(({ level, label }) => {
    const found = threads.filter((thread) => familyLevel(thread) === level)
    const members = level === "needs-you" ? found.toSorted((a, b) => turn(a) - turn(b)) : found
    return members.length === 0 ? [] : [{ key: attentionKey(level), label, threads: members }]
  })
}

export const threadSections = (
  shown: ReadonlyArray<Thread>,
  groupBy: ThreadGrouping,
  telemetry: TelemetryById,
): ReadonlyArray<ThreadSection> => {
  const pinned = shown
    .filter((thread) => isPinned(thread.session))
    .toSorted((a, b) => (b.session.pinnedAt ?? "").localeCompare(a.session.pinnedAt ?? ""))
  const rest = shown.filter((thread) => !isPinned(thread.session))
  const sections: Array<ThreadSection> =
    pinned.length === 0 ? [] : [{ key: "pinned", label: "Pinned", threads: pinned }]
  if (groupBy === "none") {
    if (rest.length > 0)
      sections.push({
        key: "all",
        label: pinned.length === 0 ? undefined : "Threads",
        threads: rest,
      })
    return sections
  }
  if (groupBy === "attention") {
    const levels = attentionSections(rest, telemetry)
    const onlyRecent = sections.length === 0 && levels.every(({ key }) => key === RECENT_KEY)
    return [
      ...sections,
      ...(onlyRecent ? levels.map((level) => ({ ...level, label: undefined })) : levels),
    ]
  }
  const groups = new Map<string, { label: string; threads: Array<Thread> }>()
  const keyOf = (thread: Thread) =>
    groupBy === "project"
      ? { key: `project:${thread.project.id}`, label: thread.project.name }
      : {
          key: `status:${thread.session.status}`,
          label:
            STATUS_OPTIONS.find((option) => option.value === thread.session.status)?.label ??
            thread.session.status,
        }
  for (const thread of rest) {
    const { key, label } = keyOf(thread)
    const group = groups.get(key) ?? { label, threads: [] }
    group.threads.push(thread)
    groups.set(key, group)
  }
  const ordered = [...groups].toSorted(([a, left], [b, right]) =>
    groupBy === "project"
      ? left.label.localeCompare(right.label)
      : STATUS_OPTIONS.findIndex((option) => `status:${option.value}` === a) -
        STATUS_OPTIONS.findIndex((option) => `status:${option.value}` === b),
  )
  for (const [key, group] of ordered) sections.push({ key, ...group })
  return sections
}

const STORAGE_KEY = "humanity.threadFilter"
const STORED_VERSION = 2

const isProvider = (value: unknown): value is AgentProvider =>
  AgentProvider.literals.some((provider) => provider === value)

const isStatus = (value: unknown): value is SessionStatus =>
  STATUS_OPTIONS.some((option) => option.value === value)

export const readStoredFilter = (): ThreadFilter => {
  const parsed = readStoredJson(STORAGE_KEY)
  if (typeof parsed !== "object" || parsed === null) return DEFAULT_THREAD_FILTER
  const { projectIds, providers, statuses, order, groupBy, version } = parsed as Record<
    string,
    unknown
  >
  const chosen = isGrouping(groupBy) && (groupBy !== "none" || version === STORED_VERSION)
  return {
    projectIds: Array.isArray(projectIds)
      ? projectIds.filter((id): id is string => typeof id === "string")
      : DEFAULT_THREAD_FILTER.projectIds,
    providers: Array.isArray(providers)
      ? providers.filter(isProvider)
      : DEFAULT_THREAD_FILTER.providers,
    statuses: Array.isArray(statuses) ? statuses.filter(isStatus) : DEFAULT_THREAD_FILTER.statuses,
    order: order === "oldest" ? "oldest" : "newest",
    groupBy: chosen ? groupBy : DEFAULT_THREAD_FILTER.groupBy,
  }
}

export const storeFilter = (filter: ThreadFilter) =>
  writeStoredJson(STORAGE_KEY, { ...filter, version: STORED_VERSION })
