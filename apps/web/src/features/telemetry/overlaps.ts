import { overlappingFiles, type Session, type ThreadTelemetry } from "@humanity/contracts"

export interface ThreadOverlap {
  readonly session: Session
  readonly files: ReadonlyArray<string>
}

export const threadOverlaps = (
  session: Session,
  sessions: ReadonlyArray<Session>,
  telemetry: ReadonlyMap<string, ThreadTelemetry>,
): ReadonlyArray<ThreadOverlap> => {
  const mine = telemetry.get(session.id)?.diff?.paths ?? []
  if (mine.length === 0) return []
  return sessions.flatMap((other) => {
    if (
      other.id === session.id ||
      other.projectId !== session.projectId ||
      other.status === "ended" ||
      other.worktreePath === session.worktreePath
    ) {
      return []
    }
    const files = overlappingFiles(mine, telemetry.get(other.id)?.diff?.paths ?? [])
    return files.length === 0 ? [] : [{ session: other, files }]
  })
}

const whereOf = (overlaps: ReadonlyArray<ThreadOverlap>): string => {
  const [only] = overlaps
  return overlaps.length === 1 && only !== undefined
    ? `thread “${only.session.title}”`
    : `${overlaps.length} other threads`
}

export const overlapSummary = (overlaps: ReadonlyArray<ThreadOverlap>): string => {
  const files = new Set(overlaps.flatMap((overlap) => overlap.files)).size
  return `${files} file${files === 1 ? "" : "s"} also changed in ${whereOf(overlaps)}`
}

export const fileOverlapSummary = (overlaps: ReadonlyArray<ThreadOverlap>): string =>
  `Also changed in ${whereOf(overlaps)}`
