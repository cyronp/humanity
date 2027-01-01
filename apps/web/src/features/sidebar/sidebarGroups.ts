import { checksFailed, type SidebarGroup } from "@humanity/contracts"
import type { TelemetryById } from "@/features/attention/nextThread"
import { readStoredJson, writeStoredJson } from "@/lib/storage"
import {
  attentionSections,
  isPinned,
  RECENT_KEY,
  type Thread,
  type ThreadGrouping,
  type ThreadSection,
  threadSections,
} from "./threadFilter.ts"
import { type ThreadNode, threadTree } from "./threadTree.ts"

export interface GroupNode {
  readonly group: SidebarGroup
  readonly depth: number
  readonly groups: ReadonlyArray<GroupNode>
  readonly threads: ReadonlyArray<ThreadNode>
  readonly count: number
  readonly waiting: number
  readonly stopped: number
  readonly failing: number
}

export interface SidebarLayout {
  readonly head: ReadonlyArray<ThreadSection>
  readonly groups: ReadonlyArray<GroupNode> | undefined
  readonly tail: ReadonlyArray<ThreadSection>
}

/** The rows of one list of threads, once folded teams are left out. */
export type RowsOf = (nodes: ReadonlyArray<ThreadNode>) => ReadonlyArray<ThreadNode>

const byPosition = (a: SidebarGroup, b: SidebarGroup) =>
  a.position - b.position || a.createdAt.localeCompare(b.createdAt)

const sum = (nodes: ReadonlyArray<GroupNode>, key: "count" | "waiting" | "stopped" | "failing") =>
  nodes.reduce((total, node) => total + node[key], 0)

export const groupThreads = (
  threads: ReadonlyArray<Thread>,
  groups: ReadonlyArray<SidebarGroup>,
  keepEmpty: boolean,
  telemetry: TelemetryById,
): { readonly groups: ReadonlyArray<GroupNode>; readonly ungrouped: ReadonlyArray<Thread> } => {
  const ids = new Set(groups.map((group) => group.id))
  const children = new Map<string | null, Array<SidebarGroup>>()
  for (const group of groups.toSorted(byPosition)) {
    const parent =
      group.parentId !== null && group.parentId !== group.id && ids.has(group.parentId)
        ? group.parentId
        : null
    const siblings = children.get(parent) ?? []
    siblings.push(group)
    children.set(parent, siblings)
  }
  const members = new Map<string, Array<Thread>>()
  const ungrouped: Array<Thread> = []
  for (const thread of threads) {
    const groupId = thread.session.sidebarGroupId
    if (groupId != null && ids.has(groupId)) {
      const list = members.get(groupId) ?? []
      list.push(thread)
      members.set(groupId, list)
    } else {
      ungrouped.push(thread)
    }
  }
  const seen = new Set<string>()
  const build = (group: SidebarGroup, depth: number): ReadonlyArray<GroupNode> => {
    if (seen.has(group.id)) return []
    seen.add(group.id)
    const inner = (children.get(group.id) ?? []).flatMap((child) => build(child, depth + 1))
    const own = members.get(group.id) ?? []
    const count = own.length + sum(inner, "count")
    if (!keepEmpty && count === 0) return []
    return [
      {
        group,
        depth,
        groups: inner,
        threads: threadTree(own),
        count,
        waiting:
          own.filter((thread) => thread.session.status === "waiting_for_human").length +
          sum(inner, "waiting"),
        stopped:
          own.filter((thread) => thread.session.status === "error").length + sum(inner, "stopped"),
        failing:
          own.filter(({ session }) => checksFailed(session, telemetry.get(session.id))).length +
          sum(inner, "failing"),
      },
    ]
  }
  return { groups: (children.get(null) ?? []).flatMap((group) => build(group, 0)), ungrouped }
}

export const showsOwnGroups = (groupBy: ThreadGrouping): boolean =>
  groupBy === "none" || groupBy === "attention"

export const sidebarLayout = (
  shown: ReadonlyArray<Thread>,
  groupBy: ThreadGrouping,
  groups: ReadonlyArray<SidebarGroup> | undefined,
  keepEmpty: boolean,
  telemetry: TelemetryById,
): SidebarLayout => {
  if (!showsOwnGroups(groupBy) || groups === undefined) {
    return { head: threadSections(shown, groupBy, telemetry), groups: undefined, tail: [] }
  }
  const pinned = shown.filter((thread) => isPinned(thread.session))
  const grouped = groupThreads(
    shown.filter((thread) => !isPinned(thread.session)),
    groups,
    keepEmpty,
    telemetry,
  )
  const pinnedSections = threadSections(pinned, "none", telemetry)
  if (groupBy === "attention") {
    const levels = attentionSections(grouped.ungrouped, telemetry)
    return {
      head: [...pinnedSections, ...levels.filter(({ key }) => key !== RECENT_KEY)],
      groups: grouped.groups,
      tail: levels.filter(({ key }) => key === RECENT_KEY),
    }
  }
  return {
    head: pinnedSections,
    groups: grouped.groups,
    tail:
      grouped.ungrouped.length === 0
        ? []
        : [{ key: "ungrouped", label: undefined, threads: grouped.ungrouped }],
  }
}

export const openThreadsOf = (
  nodes: ReadonlyArray<GroupNode>,
  closed: ReadonlySet<string>,
  rowsOf: RowsOf = (nodes) => nodes,
): ReadonlyArray<ThreadNode> =>
  nodes.flatMap((node) =>
    closed.has(node.group.id)
      ? []
      : [...openThreadsOf(node.groups, closed, rowsOf), ...rowsOf(node.threads)],
  )

export const layoutThreads = (
  layout: SidebarLayout,
  closed: ReadonlySet<string>,
  rowsOf: RowsOf = (nodes) => nodes,
): ReadonlyArray<ThreadNode> => [
  ...layout.head.flatMap((section) => rowsOf(threadTree(section.threads))),
  ...openThreadsOf(layout.groups ?? [], closed, rowsOf),
  ...layout.tail.flatMap((section) => rowsOf(threadTree(section.threads))),
]

const groupOrder = (nodes: ReadonlyArray<GroupNode>): ReadonlyArray<string> =>
  nodes.flatMap((node) => [
    node.group.id,
    ...groupOrder(node.groups),
    ...node.threads.map(({ thread }) => thread.session.id),
  ])

const sectionOrder = (section: ThreadSection): ReadonlyArray<string> => [
  section.key,
  ...threadTree(section.threads).map(({ thread }) => thread.session.id),
]

export const layoutOrder = (layout: SidebarLayout): string =>
  [
    ...layout.head.flatMap(sectionOrder),
    ...groupOrder(layout.groups ?? []),
    ...layout.tail.flatMap(sectionOrder),
  ].join(" ")

export const descendantIds = (node: GroupNode): ReadonlyArray<string> =>
  node.groups.flatMap((child) => [child.group.id, ...descendantIds(child)])

export interface GroupChoice {
  readonly group: SidebarGroup
  readonly depth: number
}

export const groupChoices = (groups: ReadonlyArray<SidebarGroup>): ReadonlyArray<GroupChoice> => {
  const visit = (nodes: ReadonlyArray<GroupNode>): ReadonlyArray<GroupChoice> =>
    nodes.flatMap((node) => [{ group: node.group, depth: node.depth }, ...visit(node.groups)])
  return visit(groupThreads([], groups, true, new Map()).groups)
}

const CLOSED_KEY = "humanity.sidebar.closedGroups"

export const readClosedGroups = (): ReadonlySet<string> => {
  const stored = readStoredJson(CLOSED_KEY)
  return new Set(
    Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [],
  )
}

export const storeClosedGroups = (closed: ReadonlySet<string>) =>
  writeStoredJson(CLOSED_KEY, [...closed])
