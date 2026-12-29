import { Schema } from "effect"
import { SessionId } from "./Session.ts"

export const ActivityFile = Schema.Struct({
  path: Schema.String,
  /** A tool is changing it now. */
  editing: Schema.Array(SessionId),
  /** Changed in the folder, by a turn of these threads. */
  edited: Schema.Array(SessionId),
  /** Changed in a folder several threads share, and nobody knows by which. */
  shared: Schema.Array(SessionId),
  overlap: Schema.Boolean,
})
export type ActivityFile = typeof ActivityFile.Type

export const ActivityThread = Schema.Struct({
  sessionId: SessionId,
  worktree: Schema.String,
  inWorktree: Schema.Boolean,
  activity: Schema.NullOr(Schema.String),
})
export type ActivityThread = typeof ActivityThread.Type

export const ActivityMap = Schema.Struct({
  threads: Schema.Array(ActivityThread),
  files: Schema.Array(ActivityFile),
  /** There are more changed files than Humanity lists. */
  cut: Schema.Boolean,
})
export type ActivityMap = typeof ActivityMap.Type

export interface ThreadWork {
  readonly sessionId: SessionId
  readonly worktree: string
  readonly inWorktree: boolean
  readonly activity: string | null
  /** Paths, relative to the folder, that a running tool changes. */
  readonly editing: ReadonlyArray<string>
  readonly changed: ReadonlyArray<string>
  /** The ones the thread's own turns are known to have changed. */
  readonly touched: ReadonlyArray<string>
}

const MAX_ACTIVITY_FILES = 500

export const activityMap = (threads: ReadonlyArray<ThreadWork>): ActivityMap => {
  const files = new Map<
    string,
    { editing: Set<SessionId>; edited: Set<SessionId>; shared: Set<SessionId>; places: Set<string> }
  >()
  const fileAt = (path: string) => {
    const known = files.get(path)
    if (known !== undefined) return known
    const fresh = {
      editing: new Set<SessionId>(),
      edited: new Set<SessionId>(),
      shared: new Set<SessionId>(),
      places: new Set<string>(),
    }
    files.set(path, fresh)
    return fresh
  }
  for (const thread of threads) {
    const beside = threads.filter((each) => each.worktree === thread.worktree)
    for (const path of thread.editing) {
      const file = fileAt(path)
      file.editing.add(thread.sessionId)
      file.places.add(thread.worktree)
    }
    for (const path of thread.changed) {
      const file = fileAt(path)
      file.places.add(thread.worktree)
      const owners = beside.filter((each) => each.touched.includes(path))
      if (beside.length === 1) file.edited.add(thread.sessionId)
      else if (owners.length === 1) {
        if (owners[0]?.sessionId === thread.sessionId) file.edited.add(thread.sessionId)
      } else file.shared.add(thread.sessionId)
    }
  }
  const all = [...files]
    .map(([path, file]): ActivityFile => {
      const known = new Set([...file.editing, ...file.edited])
      return {
        path,
        editing: [...file.editing],
        edited: [...file.edited],
        shared: [...file.shared],
        overlap: known.size > 1 || file.places.size > 1,
      }
    })
    .toSorted(
      (a, b) =>
        Number(b.overlap) - Number(a.overlap) ||
        b.editing.length - a.editing.length ||
        a.path.localeCompare(b.path),
    )
  return {
    threads: threads.map(({ sessionId, worktree, inWorktree, activity }) => ({
      sessionId,
      worktree,
      inWorktree,
      activity,
    })),
    files: all.slice(0, MAX_ACTIVITY_FILES),
    cut: all.length > MAX_ACTIVITY_FILES,
  }
}

const EDITORS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit", "ApplyPatch"])

/** The files a tool call changes. A read changes none. */
export const editedPathsOf = (toolName: string, input: unknown): ReadonlyArray<string> => {
  if (!EDITORS.has(toolName) || typeof input !== "object" || input === null) return []
  const fields = input as Record<string, unknown>
  const changes = fields["changes"]
  const paths = [
    fields["file_path"],
    fields["notebook_path"],
    fields["path"],
    ...(Array.isArray(changes)
      ? changes.map((each: unknown) =>
          typeof each === "object" && each !== null
            ? (each as Record<string, unknown>)["path"]
            : "",
        )
      : []),
  ]
  return paths.filter((path): path is string => typeof path === "string" && path.trim() !== "")
}
