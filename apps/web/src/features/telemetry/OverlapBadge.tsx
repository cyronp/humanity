import { useAtomValue } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { GitFork, TriangleAlert } from "lucide-react"
import { useMemo } from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { allSessionsAtom } from "@/features/session/atoms"
import { requestOpenFile } from "@/features/files/openRequest"
import { useAllTelemetry } from "./atoms.ts"
import { overlapSummary, threadOverlaps } from "./overlaps.ts"

export const useThreadOverlaps = (session: Session) => {
  const sessions = useAtomValue(allSessionsAtom)
  const telemetry = useAllTelemetry()
  return useMemo(
    () => threadOverlaps(session, AsyncResult.isSuccess(sessions) ? sessions.value : [], telemetry),
    [session, sessions, telemetry],
  )
}

export function OverlapBadge({
  session,
  compact = false,
  className,
}: {
  readonly session: Session
  readonly compact?: boolean
  readonly className?: string
}) {
  const overlaps = useThreadOverlaps(session)
  if (overlaps.length === 0) return null
  const summary = overlapSummary(overlaps)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            compact ? "shrink-0" : "min-w-0",
            "flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2 py-0.5 text-xs text-warning hover:bg-warning/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            className,
          )}
          aria-label={summary}
          title={summary}
        >
          <TriangleAlert className="size-3.5 shrink-0" />
          <span className="truncate">
            {compact ? new Set(overlaps.flatMap((overlap) => overlap.files)).size : summary}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 p-0">
        <div className="border-b px-3 py-2">
          <p className="text-sm font-medium">Files other threads also changed</p>
          <p className="text-xs text-muted-foreground">
            Their uncommitted changes touch the same files; merging both may conflict.
          </p>
        </div>
        <div className="flex max-h-80 flex-col divide-y overflow-y-auto">
          {overlaps.map(({ session: other, files }) => (
            <div key={other.id} className="flex flex-col gap-1 px-3 py-2">
              <Link
                to="/projects/$projectId/sessions/$sessionId"
                params={{ projectId: other.projectId, sessionId: other.id }}
                className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-file-ref hover:underline"
              >
                <span className="truncate">{other.title}</span>
              </Link>
              <span className="flex min-w-0 items-center gap-1 font-mono text-xs text-muted-foreground">
                <GitFork className="size-3 shrink-0" />
                <span className="truncate">{other.branch}</span>
              </span>
              <ul className="flex flex-col">
                {files.map((file) => (
                  <li key={file}>
                    <button
                      type="button"
                      onClick={() => requestOpenFile(session.id, file)}
                      title={`Open ${file} in Files`}
                      className="max-w-full truncate font-mono text-xs hover:underline"
                    >
                      {file}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
