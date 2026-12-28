import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { isNoProject, type Session } from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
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
import { useLeaveThreads } from "@/features/panes/openBeside"
import { useProject } from "@/features/projects/atoms"
import { allSessionsAtom, deleteSessionAtom } from "@/features/session/atoms"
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
  const sessions = useAtomValue(allSessionsAtom)
  const leave = useLeaveThreads()
  const onEnd = project?.settings.worktreeOnEnd ?? "ask"
  const [removeChoice, setRemoveChoice] = useState<boolean>()
  const plain = isNoProject(session?.projectId)
  const removable = plain || session?.inWorktree === true
  const removeWorktree = removable && (removeChoice ?? onEnd === "remove")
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
    leave(
      runs.map(({ id }) => id),
      AsyncResult.isSuccess(sessions) ? sessions.value : [],
    )
    close()
  }

  return (
    <AlertDialog open={session !== undefined} onOpenChange={(open) => !open && close()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Delete {title === "" ? "this thread" : `“${title}”`}
            {several && ` and its ${runs.length} runs`}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {several
              ? `${running ? "Agents that are working stop. " : ""}Every run's conversation, notes, terminals and checkpoints are deleted for good. Their branches stay.`
              : `${running ? "Its agent is working and stops. " : ""}Its conversation, notes, terminals and checkpoints are deleted for good. ${plain ? (removeWorktree ? "" : `Files it made stay in ${session?.worktreePath ?? ""}.`) : "Its branch stays."}`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {removeWorktree && (
          <p className="px-2.5 pb-2.5 text-2sm text-warning">
            {plain
              ? "Every file in its folder is deleted."
              : "Changes that are not committed are lost."}
          </p>
        )}
        {error !== undefined && (
          <p role="alert" className="px-2.5 pb-2.5 text-2sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <span className="flex min-w-0 flex-1 items-center gap-2 pl-2.5">
            {removable && onEnd !== "keep" && (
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
                  {plain
                    ? "Delete the files it made too"
                    : several
                      ? "Delete their worktrees too"
                      : "Delete its worktree too"}
                </Label>
              </>
            )}
          </span>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={pending} onClick={() => void confirm()}>
            {pending && <Spinner />}
            Delete
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
