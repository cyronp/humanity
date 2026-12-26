import type { Session, SidebarGroup } from "@humanity/contracts"
import type { TelemetryById } from "@/features/attention/nextThread"
import { modPressed, type ShortcutKey } from "@/lib/shortcuts"
import { foldRunsBy } from "@/features/compare/runs"
import { layoutThreads, sidebarLayout } from "./sidebarGroups.ts"
import { selectThreads, type Thread, type ThreadFilter } from "./threadFilter.ts"

export interface NumberKey extends ShortcutKey {
  readonly code: string
}

const LAST = 9

export const threadNumberOf = (event: NumberKey, mac: boolean): number | undefined => {
  if (!modPressed(event, mac) || event.altKey || event.shiftKey) return undefined
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1] ?? /^[1-9]$/.exec(event.key)?.[0]
  return digit === undefined ? undefined : Number(digit)
}

export const numberedThreads = (
  threads: ReadonlyArray<Thread>,
  filter: ThreadFilter,
  telemetry: TelemetryById,
  groups: ReadonlyArray<SidebarGroup> = [],
  closed: ReadonlySet<string> = new Set(),
): ReadonlyArray<Session> =>
  layoutThreads(
    sidebarLayout(
      foldRunsBy(selectThreads(threads, "", filter), (thread) => thread.session),
      filter.groupBy,
      groups.length === 0 ? undefined : groups,
      true,
      telemetry,
    ),
    closed,
  ).map((node) => node.thread.session)

export const threadAtNumber = (
  threads: ReadonlyArray<Session>,
  number: number,
): Session | undefined => (number === LAST ? threads.at(-1) : threads[number - 1])
