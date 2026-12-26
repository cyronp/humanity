import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { type DiffHunk, type FileDiff, plural, type Session } from "@humanity/contracts"
import { hunkHeader } from "@humanity/diff"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CircleCheck } from "lucide-react"
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Kbd } from "@/components/ui/kbd"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { discardChangesAtom } from "@/features/files/atoms"
import { nextUnviewed, useViewedFiles, viewStateOf } from "@/features/diff/viewedFiles"
import { describeCause } from "@/lib/errors"
import { useUiPreferences } from "@/lib/uiPreferences"
import { DiffOptions } from "./DiffToolbar.tsx"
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
import {
  ChangedAgain,
  diffLinks,
  FileActions,
  FileDiffBody,
  FileDiffView,
  FilePath,
} from "@/features/diff/FileDiffView"
import { PanelEmpty } from "@/components/PanelEmpty"
import { commentsLabel, type InsertBlock } from "@/features/chat/blocks"
import { requestOpenFile } from "@/features/files/openRequest"
import { FileOverlap, useThreadOverlaps } from "@/features/telemetry/FileOverlap"
import { publicationAtom, sessionDiffAtom, sessionDiffViewAtom } from "../atoms.ts"
import { useCommitDraft } from "../drafts.ts"
import { CheckoutMovedNote } from "./CheckoutMovedNote.tsx"
import { checkoutMoved } from "./publication.ts"
import { ReviewList } from "./ReviewList.tsx"
import { ReviewNote } from "./ReviewNote.tsx"
import { ReviewProgress } from "./ReviewProgress.tsx"

export const fileKey = (file: FileDiff) => `${file.kind}:${file.filePath}`

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

const NO_FILES: ReadonlyArray<FileDiff> = []

const sectionLabel = (file: FileDiff) => `Changes to ${file.filePath}`

const commentButtonIn = (root: HTMLElement, scope: Element | null | undefined) =>
  [...root.querySelectorAll<HTMLElement>("tr:hover [data-comment-line]")].at(-1) ??
  scope?.querySelector<HTMLElement>('[data-comment-line="add"]') ??
  scope?.querySelector<HTMLElement>('[data-comment-line="remove"]') ??
  scope?.querySelector<HTMLElement>("[data-comment-line]")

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
  split = false,
}: {
  readonly session: Session
  readonly onInsert?: InsertBlock | undefined
  readonly onReference?: ((reference: string) => void) | undefined
  readonly open: ReadonlySet<string>
  readonly onOpenChange: (key: string, open: boolean) => void
  readonly split?: boolean
}) {
  const [{ diffLayout, ignoreWhitespace }, setPreferences] = useUiPreferences()
  const [context, setContext] = useState<number | null>(null)
  const plain = !ignoreWhitespace && context === null
  const viewAtom = plain
    ? sessionDiffAtom(session.id)
    : sessionDiffViewAtom(JSON.stringify({ sessionId: session.id, ignoreWhitespace, context }))
  const diff = useAtomValue(viewAtom)
  const plainDiff = useAtomValue(sessionDiffAtom(session.id))
  const refreshView = useAtomRefresh(viewAtom)
  const refreshPlain = useAtomRefresh(sessionDiffAtom(session.id))
  const discard = useAtomSet(discardChangesAtom, { mode: "promiseExit" })
  const [discarding, setDiscarding] = useState<Discarding>()
  const [discardError, setDiscardError] = useState<string>()
  const [discardPending, setDiscardPending] = useState(false)
  const { viewed, setViewed } = useViewedFiles(session.id)
  const container = useRef<HTMLDivElement>(null)
  const publication = useAtomValue(publicationAtom(session.id))
  const overlaps = useThreadOverlaps(session)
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
  const files = AsyncResult.isSuccess(diff) ? diff.value.files : NO_FILES
  const [{ excludedPaths }, setCommitDraft] = useCommitDraft(session.id)
  const pickable = AsyncResult.isSuccess(publication)
  const pick = (paths: ReadonlyArray<string>, picked: boolean) =>
    setCommitDraft((current) => {
      const others = current.excludedPaths.filter((path) => !paths.includes(path))
      return { ...current, excludedPaths: picked ? others : [...others, ...paths] }
    })
  const originals = useMemo(
    () =>
      new Map(
        (AsyncResult.isSuccess(plainDiff) ? plainDiff.value.files : NO_FILES).map((file) => [
          fileKey(file),
          file,
        ]),
      ),
    [plainDiff],
  )
  const originalOf = (file: FileDiff) => originals.get(fileKey(file)) ?? file
  const stale = staleComments([...originals.values()], comments)
  const states = files.map((file) => viewStateOf(viewed, fileKey(file), originalOf(file)))
  const viewedCount = states.filter((state) => state === "viewed").length
  const finished = files.length > 0 && viewedCount === files.length
  const firstLeft = states.findIndex((state) => state !== "viewed")
  const openAt = files.findIndex((file, at) => open.has(fileKey(file)) && states[at] !== "viewed")

  const allPaths = [...originals.values()].map((file) => file.filePath)
  const pickedCount = allPaths.filter((path) => !excludedPaths.includes(path)).length

  const [selected, setSelected] = useState<string>()
  const selectedAt = files.findIndex((file) => fileKey(file) === selected)
  const currentAt = [selectedAt, openAt, firstLeft, 0].find((at) => at >= 0) ?? 0
  const current = split ? files[currentAt] : undefined
  if (current !== undefined && fileKey(current) !== selected) setSelected(fileKey(current))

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
        `[aria-label="${CSS.escape(sectionLabel(file))}"]`,
      )
      section?.querySelector<HTMLElement>("[data-diff-anchor]")?.focus({ preventScroll: true })
      section?.scrollIntoView({ block: "start", behavior: "smooth" })
    })
  }

  const select = (at: number) => {
    const file = files[at]
    if (file === undefined) return
    setSelected(fileKey(file))
    requestAnimationFrame(() =>
      container.current
        ?.querySelector('[aria-current="true"]')
        ?.scrollIntoView({ block: "nearest" }),
    )
  }

  const mark = (at: number, next: boolean, advance: boolean) => {
    const file = files[at]
    if (file === undefined) return
    const key = fileKey(file)
    setViewed(key, originalOf(file), next)
    if (!next) return
    if (!split) onOpenChange(key, false)
    const following = advance ? nextUnviewed(states, at) : undefined
    const target = following === undefined ? undefined : files[following]
    if (following === undefined || target === undefined) {
      if (advance) {
        container.current
          ?.closest("[data-shelf-pane]")
          ?.querySelector<HTMLElement>("[data-commit-message]")
          ?.focus()
      }
      return
    }
    if (split) select(following)
    else jump(target)
  }

  const openFirst = useEffectEvent(() => {
    const first = files[firstLeft]
    if (first === undefined || files.some((file) => open.has(fileKey(file)))) return
    onOpenChange(fileKey(first), true)
  })
  const listed = !split && files.length > 0
  useEffect(() => {
    if (listed) openFirst()
  }, [listed])

  const moveBy = (step: 1 | -1) => {
    if (split) {
      select(Math.min(files.length - 1, Math.max(0, currentAt + step)))
      return
    }
    const anchors = [
      ...(container.current?.querySelectorAll<HTMLElement>("[data-diff-anchor]") ?? []),
    ]
    const at = anchors.findIndex((anchor) => anchor === document.activeElement)
    const next =
      at === -1
        ? step === 1
          ? 0
          : anchors.length - 1
        : Math.min(anchors.length - 1, Math.max(0, at + step))
    anchors[next]?.focus()
    anchors[next]?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }

  const focusedSection = () =>
    document.activeElement?.closest<HTMLElement>('section[aria-label^="Changes to "]') ?? undefined

  const viewCurrent = () => {
    if (split) {
      mark(currentAt, states[currentAt] !== "viewed", true)
      return
    }
    const label = focusedSection()?.getAttribute("aria-label")
    const focusedAt = files.findIndex((file) => sectionLabel(file) === label)
    const at = focusedAt >= 0 ? focusedAt : openAt
    if (at >= 0) {
      mark(at, states[at] !== "viewed", true)
      return
    }
    const first = files[firstLeft]
    if (first !== undefined) jump(first)
  }

  const comment = (root: HTMLElement) => {
    const hunk = document.activeElement?.closest('[data-diff-anchor="hunk"]')?.parentElement
    const file = openAt < 0 ? undefined : files[openAt]
    const scope = split
      ? root
      : (hunk ??
        focusedSection() ??
        (file === undefined
          ? undefined
          : root.querySelector(`[aria-label="${CSS.escape(sectionLabel(file))}"]`)))
    commentButtonIn(root, scope)?.click()
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const root = container.current
    const { key, target } = event
    if (root === null || files.length === 0 || !["j", "k", "v", "c"].includes(key)) return
    if (event.altKey || event.ctrlKey || event.metaKey || isTyping(target)) return
    const pane = root.closest("[data-shelf-pane]") ?? root
    const loose = target === document.body
    const near =
      target instanceof Element &&
      (pane.contains(target) || target.closest("[data-tool-rail]") !== null)
    if (!loose && !near) return
    if (loose && document.querySelector('[role="dialog"], [role="menu"]') !== null) return
    if (loose && key === "c" && document.querySelector("[data-decide]") !== null) return
    event.preventDefault()
    event.stopPropagation()
    if (key === "j" || key === "k") moveBy(key === "j" ? 1 : -1)
    else if (event.repeat) return
    else if (key === "v") viewCurrent()
    else comment(root)
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener("keydown", listener, true)
    return () => window.removeEventListener("keydown", listener, true)
  }, [])

  if (moved) return <CheckoutMovedNote session={session} publication={publication.value} />

  const reviewOf = (file: FileDiff, at: number) => ({
    layout: diffLayout,
    viewed: states[at] === "viewed",
    changedAgain: states[at] === "changed",
    onViewedChange: (next: boolean) => mark(at, next, open.has(fileKey(file))),
    ...(pickable
      ? {
          picked: !excludedPaths.includes(file.filePath),
          onPickedChange: (next: boolean) => pick([file.filePath], next),
        }
      : {}),
    ...(writable
      ? {
          onDiscardFile: () => setDiscarding({ file }),
          ...(file.kind === "modify" && !file.binary
            ? { onDiscardHunk: (hunk: DiffHunk) => setDiscarding({ file, hunk }) }
            : {}),
        }
      : {}),
    onExpandContext: () => setContext((lines) => (lines ?? 3) + 20),
  })
  const openInFiles = (path: string, line: number) => requestOpenFile(session.id, path, line)
  const followingOf = (at: number) => {
    const following = nextUnviewed(states, at)
    return following === undefined ? undefined : files[following]
  }

  const overlapOf = (file: FileDiff) => (
    <FileOverlap session={session} path={file.filePath} overlaps={overlaps} />
  )
  const note = (
    <ReviewNote
      comments={comments.length}
      stale={stale.size}
      finished={finished}
      onAdd={
        onInsert === undefined
          ? undefined
          : () => {
              onInsert(formatReviewComments(comments), commentsLabel(comments))
              store.clear()
            }
      }
      onDiscard={store.clear}
    />
  )
  const options = (
    <DiffOptions
      layout={diffLayout}
      ignoreWhitespace={ignoreWhitespace}
      onLayoutChange={(next) => setPreferences({ diffLayout: next })}
      onIgnoreWhitespaceChange={(next) => setPreferences({ ignoreWhitespace: next })}
      list={
        split
          ? undefined
          : {
              files,
              onExpandAll: () => files.forEach((file) => onOpenChange(fileKey(file), true)),
              onCollapseAll: () => files.forEach((file) => onOpenChange(fileKey(file), false)),
              onJump: jump,
            }
      }
    />
  )
  const progress = (
    <div className="flex min-w-0 items-center gap-2.5">
      {pickable && allPaths.length > 0 && (
        <Checkbox
          checked={pickedCount === allPaths.length ? true : pickedCount > 0 && "indeterminate"}
          onCheckedChange={() => pick(allPaths, pickedCount < allPaths.length)}
          aria-label="Commit every file"
          title={`${pickedCount} of ${plural(allPaths.length, "file")} in the next commit`}
        />
      )}
      <ReviewProgress viewed={viewedCount} total={files.length} />
    </div>
  )
  const nothing =
    originals.size > 0 ? (
      <PanelEmpty>Only whitespace changed, and it is hidden.</PanelEmpty>
    ) : (
      <PanelEmpty>
        No uncommitted changes on <code>{session.branch}</code>.
      </PanelEmpty>
    )
  const discardDialog = (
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
          <AlertDialogTitle>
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
        {discardError !== undefined && (
          <p role="alert" className="px-2.5 pb-2.5 text-2sm whitespace-pre-line text-destructive">
            {discardError}
          </p>
        )}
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
  )

  if (split) {
    return (
      <div ref={container} className="flex min-h-0 flex-1">
        <div className="flex w-80 shrink-0 flex-col border-r">
          <div className="flex h-10 shrink-0 items-center px-3.5">{progress}</div>
          <ScrollArea className="min-h-0 flex-1">
            <ReviewList
              items={files.map((file, at) => ({
                key: fileKey(file),
                file,
                state: states[at] ?? "unviewed",
                comments: comments.filter((each) => each.path === file.filePath).length,
                notice: overlapOf(file),
                picked: !excludedPaths.includes(file.filePath),
              }))}
              current={current === undefined ? undefined : fileKey(current)}
              onSelect={select}
              onViewedChange={(at, next) => mark(at, next, at === currentAt)}
              onPickedChange={
                pickable
                  ? (at, next) => {
                      const file = files[at]
                      if (file !== undefined) pick([file.filePath], next)
                    }
                  : undefined
              }
            />
          </ScrollArea>
          <p className="flex shrink-0 flex-wrap gap-x-3 gap-y-1 px-3.5 py-2 text-xs text-muted-foreground">
            <span>
              <Kbd>J</Kbd> <Kbd>K</Kbd> move
            </span>
            <span>
              <Kbd>V</Kbd> viewed
            </span>
            {writable && (
              <span>
                <Kbd>C</Kbd> comment
              </span>
            )}
          </p>
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-10 shrink-0 items-center gap-2 border-b pr-1.5 pl-3.5">
            {current !== undefined && (
              <>
                <FilePath file={current} />
                {overlapOf(current)}
              </>
            )}
            {states[currentAt] === "changed" && <ChangedAgain className="ml-1" />}
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              {options}
              {current !== undefined && (
                <>
                  {current.kind !== "delete" && (
                    <OpenInBrowserButton sessionId={session.id} path={current.filePath} />
                  )}
                  <FileActions
                    file={current}
                    links={diffLinks(current, {
                      onReference,
                      editorRoot: session.worktreePath,
                      onOpenFile: openInFiles,
                    })}
                    onDiscard={reviewOf(current, currentAt).onDiscardFile}
                    className="opacity-100"
                  />
                  <ViewedButton
                    viewed={states[currentAt] === "viewed"}
                    next={followingOf(currentAt)?.filePath}
                    onClick={() => mark(currentAt, states[currentAt] !== "viewed", true)}
                  />
                </>
              )}
            </div>
          </header>
          {note}
          {current === undefined ? (
            nothing
          ) : (
            <ScrollArea key={fileKey(current)} className="min-h-0 flex-1">
              <section aria-label={sectionLabel(current)}>
                <FileDiffBody
                  file={current}
                  links={diffLinks(current, {
                    onReference,
                    editorRoot: session.worktreePath,
                    onOpenFile: openInFiles,
                  })}
                  comments={lineComments}
                  review={reviewOf(current, currentAt)}
                />
              </section>
            </ScrollArea>
          )}
        </div>
        {discardDialog}
      </div>
    )
  }

  return (
    <div ref={container} className="flex flex-col">
      {(files.length > 0 || originals.size > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 pr-1.5 pl-3.5">
          {progress}
          {options}
        </div>
      )}
      {note}
      <AsyncView result={diff} errorTitle="Could not read the worktree">
        {(value) =>
          value.files.length === 0 ? (
            nothing
          ) : (
            <div className="p-1">
              {value.files.map((file, at) => {
                const key = fileKey(file)
                const following = followingOf(at)
                return (
                  <FileDiffView
                    key={key}
                    file={file}
                    flat
                    notice={overlapOf(file)}
                    onReference={onReference}
                    comments={lineComments}
                    editorRoot={session.worktreePath}
                    onOpenFile={openInFiles}
                    open={open.has(key)}
                    onOpenChange={(next) => onOpenChange(key, next)}
                    review={{
                      ...reviewOf(file, at),
                      footer: states[at] !== "viewed" && (
                        <div className="flex justify-end px-1.5 pt-1.5 pb-2">
                          <ViewedButton
                            viewed={false}
                            next={following?.filePath}
                            onClick={() => mark(at, true, true)}
                          />
                        </div>
                      ),
                    }}
                    headerActions={
                      file.kind === "delete" ? undefined : (
                        <OpenInBrowserButton sessionId={session.id} path={file.filePath} />
                      )
                    }
                  />
                )
              })}
            </div>
          )
        }
      </AsyncView>
      {discardDialog}
    </div>
  )
}

function ViewedButton({
  viewed,
  next,
  onClick,
}: {
  readonly viewed: boolean
  readonly next: string | undefined
  readonly onClick: () => void
}) {
  return (
    <Button
      variant="muted"
      size="sm"
      className="h-8 shrink-0 rounded-full px-3 text-foreground"
      aria-pressed={viewed}
      onClick={onClick}
      title={viewed ? "Mark as not viewed" : next === undefined ? undefined : `Next: ${next}`}
    >
      {viewed && <CircleCheck />}
      {viewed ? "Viewed" : next === undefined ? "Viewed, write the commit" : "Viewed, next file"}
      <Kbd>V</Kbd>
    </Button>
  )
}
