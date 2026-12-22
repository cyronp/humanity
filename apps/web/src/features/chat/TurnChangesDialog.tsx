import { useAtomSet } from "@effect/atom-react"
import { type FileDiff, plural, type Session, type TurnChanges } from "@humanity/contracts"
import { Exit } from "effect"
import { FileDiff as FileDiffIcon, MessageSquareText } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { ChangeCount, FileDiffView } from "@/features/diff/FileDiffView"
import type { LineComments } from "@/features/diff/HunkView"
import {
  formatReviewComments,
  reviewComments,
  useReviewComments,
} from "@/features/diff/reviewComments"
import { requestOpenFile } from "@/features/files/openRequest"
import { commentsLabel, type InsertBlock } from "./blocks.ts"
import { turnDiffAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"

type Loaded =
  | { readonly messageId: string; readonly files: ReadonlyArray<FileDiff> }
  | { readonly messageId: string; readonly error: string }

const OPEN_WHEN_AT_MOST = 3

export function TurnChangesDialog({
  session,
  changes,
  onClose,
  onReference,
  onInsert,
}: {
  readonly session: Session
  readonly changes: TurnChanges | undefined
  readonly onClose: () => void
  readonly onReference?: ((reference: string) => void) | undefined
  readonly onInsert?: InsertBlock | undefined
}) {
  const sessionId = session.id
  const comments = useReviewComments(sessionId)
  const store = useMemo(() => reviewComments(sessionId), [sessionId])
  const writable = session.status !== "ended"
  const lineComments = useMemo(
    (): LineComments | undefined =>
      writable
        ? { list: comments, add: store.add, update: store.update, remove: store.remove }
        : undefined,
    [comments, store, writable],
  )
  const openFile = (path: string, line: number) => {
    onClose()
    requestOpenFile(sessionId, path, line)
  }
  const load = useAtomSet(turnDiffAtom, { mode: "promiseExit" })
  const [loaded, setLoaded] = useState<Loaded>()
  const [openFiles, setOpenFiles] = useState<ReadonlySet<string>>(new Set())
  const messageId = changes?.messageId

  useEffect(() => {
    if (messageId === undefined) return
    let current = true
    void load({ payload: { sessionId, messageId } }).then((exit) => {
      if (!current) return
      if (Exit.isFailure(exit)) {
        setLoaded({ messageId, error: describeCause(exit.cause) })
        return
      }
      setLoaded({ messageId, files: exit.value })
      setOpenFiles(
        new Set(
          exit.value.length <= OPEN_WHEN_AT_MOST ? exit.value.map((file) => file.filePath) : [],
        ),
      )
    })
    return () => {
      current = false
    }
  }, [load, messageId, sessionId])

  const shown = loaded?.messageId === messageId ? loaded : undefined
  const toggle = (path: string, open: boolean) =>
    setOpenFiles((previous) => {
      const next = new Set(previous)
      if (open) next.add(path)
      else next.delete(path)
      return next
    })

  return (
    <Dialog open={changes !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileDiffIcon className="size-4" />
            Changes in this turn
          </DialogTitle>
          {changes !== undefined && (
            <DialogDescription className="flex flex-wrap items-center gap-x-2">
              {plural(changes.files, "file")} changed in the thread&apos;s folder while the agent
              worked
              <ChangeCount added={changes.additions} removed={changes.deletions} />
            </DialogDescription>
          )}
        </DialogHeader>
        {comments.length > 0 && onInsert !== undefined && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
            <MessageSquareText className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              {plural(comments.length, "comment")} for the agent
            </span>
            <Button
              size="xs"
              onClick={() => {
                onInsert(formatReviewComments(comments), commentsLabel(comments))
                store.clear()
                onClose()
              }}
            >
              Add to my message
            </Button>
          </div>
        )}
        <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6">
          {shown === undefined ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> Comparing the checkpoints…
            </div>
          ) : "error" in shown ? (
            <p className="text-sm text-destructive">{shown.error}</p>
          ) : shown.files.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              The files are the same as before the turn.
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {shown.files.map((file) => (
                <FileDiffView
                  key={file.filePath}
                  file={file}
                  comments={lineComments}
                  onReference={
                    onReference === undefined
                      ? undefined
                      : (reference) => {
                          onReference(reference)
                          onClose()
                        }
                  }
                  editorRoot={session.worktreePath}
                  onOpenFile={openFile}
                  open={openFiles.has(file.filePath)}
                  onOpenChange={(open) => toggle(file.filePath, open)}
                />
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
