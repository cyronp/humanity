import { useAtomSet } from "@effect/atom-react"
import { type FileDiff, plural, type Session, type TurnChanges } from "@humanity/contracts"
import { Exit } from "effect"
import { useEffect, useMemo, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { PanelEmpty } from "@/components/PanelEmpty"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { commentsLabel, type InsertBlock } from "@/features/chat/blocks"
import { ChangeCount, FileDiffView } from "@/features/diff/FileDiffView"
import type { LineComments } from "@/features/diff/HunkView"
import {
  formatReviewComments,
  reviewComments,
  useReviewComments,
} from "@/features/diff/reviewComments"
import { requestOpenFile } from "@/features/files/openRequest"
import { describeCause } from "@/lib/errors"
import { turnDiffAtom } from "../atoms.ts"
import { PaneFooter, PaneHeader, PaneWell } from "./Pane.tsx"
import { hideTurnChanges } from "./turnChanges.ts"

type Loaded = { readonly files: ReadonlyArray<FileDiff> } | { readonly error: string }

const OPEN_WHEN_AT_MOST = 3

/** What one turn changed, in place of the thread's changes. Give it the turn's message as its key. */
export function TurnChangesPane({
  session,
  changes,
  onReference,
  onInsert,
}: {
  readonly session: Session
  readonly changes: TurnChanges
  readonly onReference?: ((reference: string) => void) | undefined
  readonly onInsert?: InsertBlock | undefined
}) {
  const sessionId = session.id
  const { messageId } = changes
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
  const load = useAtomSet(turnDiffAtom, { mode: "promiseExit" })
  const [loaded, setLoaded] = useState<Loaded>()
  const [openFiles, setOpenFiles] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    let current = true
    void load({ payload: { sessionId, messageId } }).then((exit) => {
      if (!current) return
      if (Exit.isFailure(exit)) {
        setLoaded({ error: describeCause(exit.cause) })
        return
      }
      setLoaded({ files: exit.value })
      if (exit.value.length <= OPEN_WHEN_AT_MOST) {
        setOpenFiles(new Set(exit.value.map((file) => file.filePath)))
      }
    })
    return () => {
      current = false
    }
  }, [load, messageId, sessionId])

  const toggle = (path: string, open: boolean) =>
    setOpenFiles((previous) => {
      const next = new Set(previous)
      if (open) next.add(path)
      else next.delete(path)
      return next
    })

  return (
    <>
      <PaneHeader>
        <h2 className="min-w-0 truncate font-medium">Changes in this turn</h2>
        <span className="flex-1 text-xs">
          <ChangeCount added={changes.additions} removed={changes.deletions} />
        </span>
        <Button variant="muted" size="sm" className="h-7 px-2" onClick={hideTurnChanges}>
          All changes
        </Button>
      </PaneHeader>
      <PaneWell>
        <ScrollArea className="min-h-0 flex-1">
          {loaded === undefined ? (
            <p className="flex items-center gap-2 p-3.5 text-2sm text-muted-foreground">
              <Spinner /> Comparing the checkpoints…
            </p>
          ) : "error" in loaded ? (
            <div className="p-3">
              <ErrorNote title="The changes did not load" message={loaded.error} />
            </div>
          ) : loaded.files.length === 0 ? (
            <PanelEmpty>The files are the same as before the turn.</PanelEmpty>
          ) : (
            <div className="p-1">
              {loaded.files.map((file) => (
                <FileDiffView
                  key={file.filePath}
                  flat
                  file={file}
                  comments={lineComments}
                  onReference={onReference}
                  editorRoot={session.worktreePath}
                  onOpenFile={(path, line) => requestOpenFile(sessionId, path, line)}
                  open={openFiles.has(file.filePath)}
                  onOpenChange={(open) => toggle(file.filePath, open)}
                />
              ))}
            </div>
          )}
        </ScrollArea>
      </PaneWell>
      {comments.length > 0 && onInsert !== undefined && (
        <PaneFooter className="mt-1">
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {plural(comments.length, "comment")} for the agent
          </span>
          <Button
            size="sm"
            onClick={() => {
              onInsert(formatReviewComments(comments), commentsLabel(comments))
              store.clear()
            }}
          >
            Add to my message
          </Button>
        </PaneFooter>
      )}
    </>
  )
}
