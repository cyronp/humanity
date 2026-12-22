import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { type DiffHunk, type FileDiff, type Session, plural } from "@humanity/contracts"
import { hunkHeader } from "@humanity/diff"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { MessageSquareText } from "lucide-react"
import { type KeyboardEvent, useMemo, useRef, useState } from "react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Spinner } from "@/components/ui/spinner"
import { discardChangesAtom } from "@/features/files/atoms"
import { isViewed, useViewedFiles } from "@/features/diff/viewedFiles"
import { describeCause } from "@/lib/errors"
import { useUiPreferences } from "@/lib/uiPreferences"
import { DiffToolbar } from "./DiffToolbar.tsx"
import { Button } from "@/components/ui/button"
import {
  formatReviewComments,
  reviewComments,
  staleComments,
  useReviewComments,
} from "@/features/diff/reviewComments"
import type { LineComments } from "@/features/diff/HunkView"
import { AsyncView } from "@/components/AsyncView"
import { OpenInBrowserButton } from "@/features/browser/OpenInBrowserButton"
import { FileDiffView } from "@/features/diff/FileDiffView"
import { PanelEmpty } from "@/components/PanelEmpty"
import { commentsLabel, type InsertBlock } from "@/features/chat/blocks"
import { requestOpenFile } from "@/features/files/openRequest"
import { OverlapBadge } from "@/features/telemetry/OverlapBadge"
import { publicationAtom, sessionDiffAtom, sessionDiffViewAtom } from "../atoms.ts"
import { CheckoutMovedNote } from "./CheckoutMovedNote.tsx"
import { checkoutMoved } from "./publication.ts"

export const fileKey = (file: FileDiff) => `${file.kind}:${file.filePath}`

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

interface Discarding {
  readonly file: FileDiff
  readonly hunk?: DiffHunk | undefined
}

export function DiffTab({
  session,
  onReference,
  open,
  onOpenChange,
  onInsert,
}: {
  readonly session: Session
  readonly onInsert?: InsertBlock | undefined
  readonly onReference?: ((reference: string) => void) | undefined
  readonly open: ReadonlySet<string>
  readonly onOpenChange: (key: string, open: boolean) => void
}) {
  const [{ diffLayout, ignoreWhitespace }, setPreferences] = useUiPreferences()
  const [context, setContext] = useState<number | null>(null)
  const plain = !ignoreWhitespace && context === null
  const viewAtom = plain
    ? sessionDiffAtom(session.id)
    : sessionDiffViewAtom(JSON.stringify({ sessionId: session.id, ignoreWhitespace, context }))
  const diff = useAtomValue(viewAtom)
  const refreshView = useAtomRefresh(viewAtom)
  const refreshPlain = useAtomRefresh(sessionDiffAtom(session.id))
  const discard = useAtomSet(discardChangesAtom, { mode: "promiseExit" })
  const [discarding, setDiscarding] = useState<Discarding>()
  const [discardError, setDiscardError] = useState<string>()
  const [discardPending, setDiscardPending] = useState(false)
  const { viewed, setViewed } = useViewedFiles(session.id)
  const container = useRef<HTMLDivElement>(null)
  const publication = useAtomValue(publicationAtom(session.id))
  const moved = AsyncResult.isSuccess(publication) && checkoutMoved(publication.value)
  const comments = useReviewComments(session.id)
  const store = useMemo(() => reviewComments(session.id), [session.id])
  const writable = session.status !== "ended"
  const lineComments = useMemo(
    (): LineComments | undefined =>
      writable
        ? { list: comments, add: store.add, update: store.update, remove: store.remove }
        : undefined,
    [comments, store, writable],
  )
  const files = AsyncResult.isSuccess(diff) ? diff.value.files : []
  const stale = staleComments(files, comments)
  const viewedCount = files.filter((file) => isViewed(viewed, fileKey(file), file)).length

  const confirmDiscard = async () => {
    if (discarding === undefined) return
    setDiscardPending(true)
    setDiscardError(undefined)
    const { file, hunk } = discarding
    const exit = await discard({
      payload: {
        sessionId: session.id,
        path: file.filePath,
        ...(file.previousPath === undefined ? {} : { previousPath: file.previousPath }),
        ...(hunk === undefined ? {} : { hunk }),
      },
    })
    setDiscardPending(false)
    if (Exit.isFailure(exit)) {
      setDiscardError(describeCause(exit.cause))
      return
    }
    setDiscarding(undefined)
    refreshView()
    if (!plain) refreshPlain()
  }

  const jump = (file: FileDiff) => {
    onOpenChange(fileKey(file), true)
    requestAnimationFrame(() => {
      const section = container.current?.querySelector<HTMLElement>(
        `[aria-label="Changes to ${CSS.escape(file.filePath)}"] [data-diff-anchor]`,
      )
      section?.focus()
      section?.scrollIntoView({ block: "start", behavior: "smooth" })
    })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "j" && event.key !== "k") return
    if (event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target)) return
    const anchors = [
      ...(container.current?.querySelectorAll<HTMLElement>("[data-diff-anchor]") ?? []),
    ]
    if (anchors.length === 0) return
    event.preventDefault()
    const at = anchors.findIndex((anchor) => anchor === document.activeElement)
    const next =
      at === -1
        ? event.key === "j"
          ? 0
          : anchors.length - 1
        : Math.min(anchors.length - 1, Math.max(0, at + (event.key === "j" ? 1 : -1)))
    anchors[next]?.focus()
    anchors[next]?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }

  if (moved) return <CheckoutMovedNote session={session} publication={publication.value} />
  return (
    <div ref={container} onKeyDown={onKeyDown} className="flex flex-col">
      <OverlapBadge session={session} className="mx-4 my-2 w-fit max-w-[calc(100%-2rem)]" />
      {comments.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-4 py-2 text-sm">
          <MessageSquareText className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            {plural(comments.length, "comment")} for the agent
            {stale.size > 0 && (
              <span className="text-muted-foreground">
                {" "}
                · {stale.size} on line{stale.size === 1 ? "" : "s"} no longer in the diff
              </span>
            )}
          </span>
          {onInsert !== undefined && (
            <Button
              size="xs"
              onClick={() => {
                onInsert(formatReviewComments(comments), commentsLabel(comments))
                store.clear()
              }}
              title="Put the comments in your message, to edit and send"
            >
              Add to my message
            </Button>
          )}
          <Button variant="ghost" size="xs" onClick={store.clear}>
            Discard
          </Button>
        </div>
      )}
      {files.length > 0 && (
        <DiffToolbar
          files={files}
          viewedCount={viewedCount}
          layout={diffLayout}
          ignoreWhitespace={ignoreWhitespace}
          onLayoutChange={(next) => setPreferences({ diffLayout: next })}
          onIgnoreWhitespaceChange={(next) => setPreferences({ ignoreWhitespace: next })}
          onExpandAll={() => files.forEach((file) => onOpenChange(fileKey(file), true))}
          onCollapseAll={() => files.forEach((file) => onOpenChange(fileKey(file), false))}
          onJump={jump}
        />
      )}
      <AsyncView result={diff} errorTitle="Could not read the worktree">
        {(value) =>
          value.files.length === 0 ? (
            <PanelEmpty className="px-4">
              No uncommitted changes on <code>{session.branch}</code>.
            </PanelEmpty>
          ) : (
            value.files.map((file) => {
              const key = fileKey(file)
              return (
                <FileDiffView
                  key={key}
                  file={file}
                  flat
                  onReference={onReference}
                  comments={lineComments}
                  editorRoot={session.worktreePath}
                  onOpenFile={(path, line) => requestOpenFile(session.id, path, line)}
                  open={open.has(key)}
                  onOpenChange={(next) => onOpenChange(key, next)}
                  review={{
                    layout: diffLayout,
                    viewed: isViewed(viewed, key, file),
                    onViewedChange: (next) => {
                      setViewed(key, file, next)
                      if (next) onOpenChange(key, false)
                    },
                    ...(writable
                      ? {
                          onDiscardFile: () => setDiscarding({ file }),
                          ...(file.kind === "modify" && !file.binary
                            ? { onDiscardHunk: (hunk: DiffHunk) => setDiscarding({ file, hunk }) }
                            : {}),
                        }
                      : {}),
                    onExpandContext: () => setContext((current) => (current ?? 3) + 20),
                  }}
                  headerActions={
                    file.kind === "delete" ? undefined : (
                      <OpenInBrowserButton sessionId={session.id} path={file.filePath} />
                    )
                  }
                />
              )
            })
          )
        }
      </AsyncView>
      <AlertDialog
        open={discarding !== undefined}
        onOpenChange={(next) => {
          if (!next) {
            setDiscarding(undefined)
            setDiscardError(undefined)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">
              {discarding?.hunk === undefined
                ? `Discard the changes to ${discarding?.file.filePath ?? "this file"}?`
                : `Discard hunk ${hunkHeader(discarding.hunk)}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {discarding?.hunk !== undefined
                ? `Those lines of ${discarding.file.filePath} go back to how they were in the last commit.`
                : discarding?.file.kind === "create"
                  ? "The file is new, so it is deleted."
                  : "The file goes back to how it was in the last commit."}{" "}
              Git cannot bring them back; Rewind restores only what a checkpoint held.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {discardError !== undefined && <p className="text-sm text-destructive">{discardError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={discardPending}
              onClick={() => void confirmDiscard()}
            >
              {discardPending && <Spinner />}
              Discard
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
