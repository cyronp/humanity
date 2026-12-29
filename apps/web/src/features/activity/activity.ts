import {
  type ActivityFile,
  type ActivityMap,
  groupBy,
  type Session,
  type SessionId,
} from "@humanity/contracts"

export const ACTIVITY_VIEWS = ["files", "threads", "worktrees"] as const
export type ActivityView = (typeof ACTIVITY_VIEWS)[number]

export const ACTIVITY_VIEW_LABELS: Readonly<Record<ActivityView, string>> = {
  files: "By file",
  threads: "By thread",
  worktrees: "By worktree",
}

export const threadsOf = (file: ActivityFile): ReadonlyArray<SessionId> => [
  ...new Set([...file.editing, ...file.edited, ...file.shared]),
]

export interface ActivityGroup {
  readonly key: string
  readonly threads: ReadonlyArray<SessionId>
  readonly files: ReadonlyArray<ActivityFile>
}

/** The files under each thread, or under each folder threads work in. */
export const groupActivity = (
  map: ActivityMap,
  view: "threads" | "worktrees",
): ReadonlyArray<ActivityGroup> => {
  const places =
    view === "threads"
      ? map.threads.map((thread) => ({ key: thread.sessionId as string, own: [thread] }))
      : [...groupBy(map.threads, (thread) => thread.worktree)].map(([key, own]) => ({ key, own }))
  return places.map(({ key, own }) => {
    const threads = own.map((thread) => thread.sessionId)
    return {
      key,
      threads,
      files: map.files.filter((file) => threadsOf(file).some((id) => threads.includes(id))),
    }
  })
}

/** The branches to try together: those of the worktrees that changed the same files. */
export const overlapBranches = (
  files: ReadonlyArray<ActivityFile>,
  sessions: ReadonlyArray<Session>,
): ReadonlyArray<string> => {
  const ids = new Set<string>(files.filter((file) => file.overlap).flatMap(threadsOf))
  return [
    ...new Set(
      sessions
        .filter((session) => ids.has(session.id) && session.inWorktree)
        .map((session) => session.branch),
    ),
  ]
}
