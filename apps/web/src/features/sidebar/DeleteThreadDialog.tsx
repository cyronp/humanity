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
      <AlertDialogContent
        showCloseButton={false}
        className="block bg-transparent p-0 ring-0 data-[size=default]:sm:max-w-md"
      >
        <div className="tray flex flex-col border p-1 smooth-20">
          <AlertDialogTitle className="px-2.5 pt-2 text-sm leading-5 wrap-anywhere">
            Delete {title === "" ? "this thread" : `“${title}”`}
            {several && ` and its ${runs.length} runs`}?
          </AlertDialogTitle>
          <AlertDialogDescription className="px-2.5 pt-0.5 pb-2 text-2sm">
            {several
              ? `${running ? "Agents that are working stop. " : ""}Every run's conversation, notes, terminals and checkpoints are deleted for good. Their branches stay.`
              : `${running ? "Its agent is working and stops. " : ""}Its conversation, notes, terminals and checkpoints are deleted for good. Its branch stays.`}
          </AlertDialogDescription>
          {removeWorktree && (
            <p className="px-2.5 pb-2 text-2sm text-warning">
              Changes that are not committed are lost.
            </p>
          )}
          {error !== undefined && (
            <p role="alert" className="px-2.5 pb-2 text-2sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex items-center gap-1 pt-1">
            <span className="flex min-w-0 flex-1 items-center gap-2 pl-2.5">
              {session?.inWorktree === true && onEnd !== "keep" && (
                <>
                  <Checkbox
                    id="delete-thread-worktree"
                    checked={removeWorktree}
                    onCheckedChange={(checked) => setRemoveChoice(checked === true)}
                  />
                  <Label
                    htmlFor="delete-thread-worktree"
                    className="min-w-0 text-xs font-normal text-muted-foreground"
                  >
                    {several ? "Delete their worktrees too" : "Delete its worktree too"}
                  </Label>
                </>
              )}
            </span>
            <AlertDialogCancel variant="muted" size="sm" className="h-8 rounded-full px-3">
              Cancel
            </AlertDialogCancel>
            <Button
              size="sm"
              className="h-8 rounded-full bg-destructive px-3 text-background hover:bg-destructive/85"
              disabled={pending}
              onClick={() => void confirm()}
            >
              {pending && <Spinner />}
              Delete
            </Button>
          </div>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
