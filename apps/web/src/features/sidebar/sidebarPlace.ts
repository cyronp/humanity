import type { Project, Session } from "@humanity/contracts"
import { needsYou, type TelemetryById } from "@/features/attention/nextThread"
import { readStoredJson, writeStoredJson } from "@/lib/storage"
import { DEFAULT_THREAD_FILTER, type Thread, type ThreadFilter } from "./threadFilter.ts"

export type SidebarPlace =
  | { readonly kind: "all" }
  | { readonly kind: "needs-you" }
  | { readonly kind: "project"; readonly projectId: string }

export const ALL_THREADS: SidebarPlace = { kind: "all" }
export const NEEDS_YOU: SidebarPlace = { kind: "needs-you" }

export const samePlace = (a: SidebarPlace, b: SidebarPlace): boolean =>
  a.kind === "project" && b.kind === "project" ? a.projectId === b.projectId : a.kind === b.kind

/** A project that is gone falls back to every thread. */
export const knownPlace = (
  place: SidebarPlace,
  projects: ReadonlyArray<Pick<Project, "id">>,
): SidebarPlace =>
  place.kind === "project" && !projects.some(({ id }) => id === place.projectId)
    ? ALL_THREADS
    : place

/** What needs you is listed whole, so it always matches its count. */
export const placeFilter = (filter: ThreadFilter, place: SidebarPlace): ThreadFilter =>
  place.kind === "all"
    ? filter
    : place.kind === "project"
      ? { ...filter, projectIds: [place.projectId] }
      : DEFAULT_THREAD_FILTER

export const threadsInPlace = (
  threads: ReadonlyArray<Thread>,
  place: SidebarPlace,
  telemetry: TelemetryById,
): ReadonlyArray<Thread> =>
  place.kind === "needs-you"
    ? threads.filter(({ session }) => needsYou(session, telemetry))
    : threads

export const projectsNeedingYou = (
  sessions: ReadonlyArray<Session>,
  telemetry: TelemetryById,
): ReadonlySet<string> =>
  new Set(
    sessions.filter((session) => needsYou(session, telemetry)).map((session) => session.projectId),
  )

const STORAGE_KEY = "humanity.sidebar.place"

export const readStoredPlace = (): SidebarPlace => {
  const stored = readStoredJson(STORAGE_KEY)
  if (typeof stored !== "object" || stored === null) return ALL_THREADS
  const { kind, projectId } = stored as Record<string, unknown>
  if (kind === "needs-you") return NEEDS_YOU
  return kind === "project" && typeof projectId === "string"
    ? { kind: "project", projectId }
    : ALL_THREADS
}

export const storePlace = (place: SidebarPlace) => writeStoredJson(STORAGE_KEY, place)
