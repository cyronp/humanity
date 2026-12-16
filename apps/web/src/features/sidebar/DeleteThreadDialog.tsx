import { useAtomSet } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { useNavigate, useParams } from "@tanstack/react-router"
import { Exit } from "effect"
import { useState } from "react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { useProject } from "@/features/projects/atoms"
import { deleteSessionAtom } from "@/features/session/atoms"
import { clearSessionDrafts } from "@/features/session/drafts"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"

export function DeleteThreadDialog({
  session,
  onClose,
}: {
  readonly session: Session | undefined
  readonly onClose: () => void
}) {
  const remove = useAtomSet(deleteSessionAtom, { mode: "promiseExit" })
  const project = useProject(session?.projectId ?? "")
  const navigate = useNavigate()
  const { sessionId: activeId } = useParams({ strict: false })
  const onEnd = project?.settings.worktreeOnEnd ?? "ask"
  const [removeChoice, setRemoveChoice] = useState<boolean>()
  const removeWorktree = session?.inWorktree === true && (removeChoice ?? onEnd === "remove")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()

  const close = () => {
    setRemoveChoice(undefined)
    setError(undefined)
    onClose()
  }

  const confirm = async () => {
    if (session === undefined) return
    setPending(true)
    setError(undefined)
    const exit = await remove({
      payload: { sessionId: session.id, removeWorktree },
      reactivityKeys: [keys.sessions(session.projectId)],
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    clearSessionDrafts(session.id)
    if (activeId === session.id) void navigate({ to: "/" })
    close()
  }

  const running = session?.status === "running" || session?.status === "waiting_for_human"

  return (
    <AlertDialog open={session !== undefined} onOpenChange={(open) => !open && close()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            Delete{" "}
            {session?.title === undefined || session.title === ""
              ? "this thread"
              : `“${session.title}”`}
            ?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {running ? "Its agent is working and stops. " : ""}
            Its conversation, terminals, notes and checkpoints are deleted for good. Its branch is
            kept, and its usage and decisions stay in their records.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {session?.inWorktree === true && onEnd !== "keep" && (
          <div className="flex items-center gap-2">
            <Checkbox
              id="delete-thread-worktree"
              checked={removeWorktree}
              onCheckedChange={(checked) => setRemoveChoice(checked === true)}
            />
            <Label htmlFor="delete-thread-worktree" className="text-sm font-normal">
              Also delete its worktree, with any uncommitted changes in it
            </Label>
          </div>
        )}
        {error !== undefined && <p className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={pending} onClick={() => void confirm()}>
            {pending && <Spinner />}
            Delete thread
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
