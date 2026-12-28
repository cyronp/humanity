import { useAtomSet } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { Exit } from "effect"
import { Archive, ArchiveRestore } from "lucide-react"
import { Button } from "@/components/ui/button"
import { runsTitle } from "@/features/compare/runs"
import { forRuns, useRunsOf } from "@/features/compare/useRuns"
import { setArchivedAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import { dropErrorAtom } from "./threadDrag.ts"

export const isShelved = (session: Session): boolean =>
  session.status === "ended" || session.archivedAt != null

export function ArchiveThreadButton({
  session,
  className,
}: {
  readonly session: Session
  readonly className?: string
}) {
  const archive = useAtomSet(setArchivedAtom, { mode: "promiseExit" })
  const setError = useAtomSet(dropErrorAtom)
  const shelved = isShelved(session)
  const title = runsTitle(useRunsOf(session))
  return (
    <Button
      variant="muted"
      size="xs"
      className={className}
      aria-label={`${shelved ? "Unarchive" : "Archive"} thread “${title}”`}
      onClick={async () => {
        const exit = await forRuns(session.id, (sessionId) =>
          archive({ payload: { sessionId, archived: !shelved } }),
        )
        setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined)
      }}
    >
      {shelved ? <ArchiveRestore /> : <Archive />}
      {shelved ? "Unarchive" : "Archive"}
    </Button>
  )
}
