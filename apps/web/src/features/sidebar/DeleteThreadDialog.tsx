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
import { runsTitle } from "@/features/compare/runs"
import { forRuns, useRunsOf } from "@/features/compare/useRuns"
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
  const runs = useRunsOf(session)
  const title = runsTitle(runs)
  const several = runs.length > 1
  const running = runs.some((run) => run.status === "running" || run.status === "waiting_for_human")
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
    const exit = await forRuns(session.id, async (sessionId) => {
      const removed = await remove({
        payload: { sessionId, removeWorktree },
        reactivityKeys: [keys.sessions(session.projectId)],
      })
      if (Exit.isSuccess(removed)) clearSessionDrafts(sessionId)
      return removed
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    if (runs.some((run) => run.id === activeId)) void navigate({ to: "/" })
    close()
  }

  return (
    <AlertDialog open={session !== undefined} onOpenChange={(open) => !open && close()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            Delete {title === "" ? "this thread" : `“${title}”`}
            {several && ` and its ${runs.length} runs`}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {several
              ? `${running ? "Agents that are working stop. " : ""}Every run's conversation, terminals, notes and checkpoints are deleted for good. Their branches are kept, and their usage and decisions stay in their records.`
              : `${running ? "Its agent is working and stops. " : ""}Its conversation, terminals, notes and checkpoints are deleted for good. Its branch is kept, and its usage and decisions stay in their records.`}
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
              {several
                ? "Also delete their worktrees, with any uncommitted changes in them"
                : "Also delete its worktree, with any uncommitted changes in it"}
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
