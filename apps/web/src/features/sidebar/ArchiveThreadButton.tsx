import { useAtomSet } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { Exit } from "effect"
import { Archive, ArchiveRestore } from "lucide-react"
import { Button } from "@/components/ui/button"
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
  return (
    <Button
      variant="muted"
      size="xs"
      className={className}
      aria-label={`${shelved ? "Unarchive" : "Archive"} thread “${session.title}”`}
      onClick={async () => {
        const exit = await archive({ payload: { sessionId: session.id, archived: !shelved } })
        setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined)
      }}
    >
      {shelved ? <ArchiveRestore /> : <Archive />}
      {shelved ? "Unarchive" : "Archive"}
    </Button>
  )
}
