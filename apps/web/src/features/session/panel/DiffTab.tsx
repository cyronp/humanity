import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type AgentComment,
  type DiffHunk,
  type DiffScope,
  type FileDiff,
  plural,
  type Session,
} from "@humanity/contracts"
import { countChanges, hunkHeader } from "@humanity/diff"
import { Exit } from "effect"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { CircleCheck } from "lucide-react"
import { type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { Hint } from "@/components/Hint"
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
import { useIsActivePane } from "@/lib/activePane"
import { describeCause } from "@/lib/errors"
import { useUiPreferences } from "@/lib/uiPreferences"
import { DiffOptions, ScopeSwitch } from "./DiffToolbar.tsx"
import { Button } from "@/components/ui/button"
import {
  commentsHere,
  FIX_THIS,
  placeAgentComments,
  unanswered,
} from "@/features/diff/agentComments"
import { useWantedComment, wantComment } from "@/features/diff/wantedComment"
import {
  formatReviewComments,
  madeIn,
  type ReviewComment,
  reviewComments,
  shownIn,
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
  ChangeCount,
  FileDiffBody,
  FileDiffView,
  FilePath,
} from "@/features/diff/FileDiffView"
import { PanelEmpty } from "@/components/PanelEmpty"
import { commentsLabel, type InsertBlock } from "@/features/chat/blocks"
import { requestOpenFile } from "@/features/files/openRequest"
import { FileOverlap, useThreadOverlaps } from "@/features/telemetry/FileOverlap"
import {
  diffViewAtom,
  dismissAgentCommentsAtom,
  publicationAtom,
  scopeDiffAtom,
  sessionCommitsAtom,
  sessionDiffAtom,
} from "../atoms.ts"
import { useCommitDraft } from "../drafts.ts"
import { AgentCommentsNote } from "./AgentCommentsNote.tsx"
import { CheckoutMovedNote } from "./CheckoutMovedNote.tsx"
import { chooseScope, latestTurn, scopeKey, turnOf, type TurnsByMessage } from "./diffScope.ts"
import { reviewRequest } from "./reviewRequest.ts"
import { checkoutMoved } from "./publication.ts"
import { ReviewList } from "./ReviewList.tsx"
import { ReviewNote } from "./ReviewNote.tsx"
import { finishMotion, glideIntoView } from "@/lib/motion"

export const fileKey = (file: FileDiff) => `${file.kind}:${file.filePath}`

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

const NO_FILES: ReadonlyArray<FileDiff> = []

const TURN_OPENS_AT_MOST = 3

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
  scope,
  turns,
  agentComments,
  activity,
  onReference,
  open,
  onOpenChange,
  onInsert,
  split = false,
  footer,
}: {
  readonly session: Session
  readonly scope: DiffScope
  readonly turns: TurnsByMessage
  readonly agentComments: ReadonlyArray<AgentComment>
  readonly activity: number
  readonly onInsert?: InsertBlock | undefined
  readonly onReference?: ((reference: string) => void) | undefined
  readonly open: ReadonlySet<string>
  readonly onOpenChange: (key: string, open: boolean) => void
  readonly split?: boolean
  readonly footer?: ReactNode
}) {
  const [{ diffLayout, ignoreWhitespace }, setPreferences] = useUiPreferences()
  const [context, setContext] = useState<number | null>(null)
  const committable = scope === "uncommitted"
  const turn = turnOf(scope)
  const plain = !ignoreWhitespace && context === null
  const viewAtom = diffViewAtom({ sessionId: session.id, scope, ignoreWhitespace, context })
  const plainAtom = scopeDiffAtom(session.id, scope)
  const diff = useAtomValue(viewAtom)
  const plainDiff = useAtomValue(plainAtom)
  const refreshView = useAtomRefresh(viewAtom)
  const refreshPlain = useAtomRefresh(plainAtom)
  const refreshShown = useEffectEvent(() => {
    if (turn !== undefined) return
    if (!committable && !AsyncResult.isInitial(plainDiff)) refreshPlain()
    if (!plain && !AsyncResult.isInitial(diff)) refreshView()
  })
  useEffect(() => refreshShown(), [activity])
  const uncommitted = useAtomValue(sessionDiffAtom(session.id))
  const commits = useAtomValue(sessionCommitsAtom(session.id))
  const discard = useAtomSet(discardChangesAtom, { mode: "promiseExit" })
  const [discarding, setDiscarding] = useState<Discarding>()
  const [discardError, setDiscardError] = useState<string>()
  const [discardPending, setDiscardPending] = useState(false)
  const { viewed, setViewed } = useViewedFiles(session.id, scope)
  const container = useRef<HTMLDivElement>(null)
  const publication = useAtomValue(publicationAtom(session.id))
  const overlaps = useThreadOverlaps(session)
  const moved = AsyncResult.isSuccess(publication) && checkoutMoved(publication.value)
  const comments = useReviewComments(session.id)
  const store = useMemo(() => reviewComments(session.id), [session.id])
  const writable = session.status !== "ended"
  const place = scopeKey(scope)
  const files = AsyncResult.isSuccess(diff) ? diff.value.files : NO_FILES
  const dismissComments = useAtomSet(dismissAgentCommentsAtom)
  const own = useMemo(
    () => comments.filter((comment) => shownIn(comment, place)),
    [comments, place],
  )
  const placed = useMemo(
    () => placeAgentComments(files, agentComments, place),
    [files, agentComments, place],
  )
  const waiting = unanswered(placed, comments)
  const lineComments = useMemo((): LineComments => {
    const dismiss = (id: string) =>
      dismissComments({ payload: { sessionId: session.id, ids: [id] } })
    return {
      list: writable ? own : [],
      update: store.update,
      remove: store.remove,
      fromAgent: placed,
      dismiss,
      ...(writable
        ? {
            add: (anchor, body) => store.add(anchor, body, place),
            answer: (comment, body) =>
              store.add(comment, body, comment.scope, { id: comment.id, body: comment.body }),
          }
        : {}),
    }
  }, [dismissComments, own, place, placed, session.id, store, writable])
  const [{ excludedPaths }, setCommitDraft] = useCommitDraft(session.id)
  const pickable = committable && AsyncResult.isSuccess(publication)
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
  const stale = staleComments(
    [...originals.values()],
    comments.filter((comment) => madeIn(comment, place)),
  )
  const states = files.map((file) => viewStateOf(viewed, fileKey(file), originalOf(file), scope))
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
      if (section == null) return
      finishMotion(section)
      glideIntoView(section, "start")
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
      if (advance && committable) {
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
    if (files.some((file) => open.has(fileKey(file)))) return
    const few = turn !== undefined && files.length <= TURN_OPENS_AT_MOST
    for (const file of few ? files : files.slice(firstLeft, firstLeft + 1)) {
      if (firstLeft >= 0) onOpenChange(fileKey(file), true)
    }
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
    if (anchors[next] !== undefined) glideIntoView(anchors[next], "nearest")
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

  const [shownComment, setShownComment] = useState<string>()
  const goTo = (target: AgentComment) => {
    const file = files.find((each) => each.filePath === target.path)
    if (file === undefined) return
    setShownComment(target.id)
    if (split) setSelected(fileKey(file))
    else onOpenChange(fileKey(file), true)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const card = container.current?.querySelector<HTMLElement>(
          `[data-agent-comment="${CSS.escape(target.id)}"]`,
        )
        if (card == null) return
        finishMotion(card.closest("section") ?? card)
        card.focus({ preventScroll: true })
        glideIntoView(card, "center")
      }),
    )
  }
  const showNext = () => {
    const at = waiting.findIndex((each) => each.id === shownComment)
    const next = waiting[at + 1] ?? waiting[0]
    if (next !== undefined) goTo(next)
  }
  const wanted = useWantedComment(session.id)
  const followWanted = useEffectEvent(() => {
    if (wanted === undefined || !AsyncResult.isSuccess(diff)) return
    const isWanted = (each: AgentComment) =>
      wanted === "first" || (each.path === wanted.path && each.body === wanted.body)
    const target = waiting.find(isWanted) ?? placed.find(isWanted)
    if (target === undefined && committable && agentComments.some(isWanted)) {
      chooseScope(session.id, "branch")
      return
    }
    wantComment(session.id, undefined)
    if (target !== undefined) goTo(target)
    else if (wanted !== "first") {
      const file = files.find((each) => each.filePath === wanted.path)
      if (file === undefined) return
      if (split) select(files.indexOf(file))
      else jump(file)
    }
  })
  useEffect(() => {
    const frame = requestAnimationFrame(() => followWanted())
    return () => cancelAnimationFrame(frame)
  }, [wanted, diff])

  const sendComments = (more: ReadonlyArray<ReviewComment> = []) => {
    const all = [...comments, ...more]
    onInsert?.(formatReviewComments(all), commentsLabel(all))
    store.clear()
    const answered = all.flatMap((each) => (each.answers === undefined ? [] : [each.answers.id]))
    if (answered.length > 0) {
      dismissComments({ payload: { sessionId: session.id, ids: answered } })
    }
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

  const inActivePane = useIsActivePane()
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const root = container.current
    const { key, target } = event
    if (!inActivePane || root === null || files.length === 0) return
    if (!["j", "k", "v", "c"].includes(key)) return
    if (event.altKey || event.ctrlKey || event.metaKey || isTyping(target)) return
    const pane = root.closest("[data-shelf-pane]") ?? root
    const loose = target === document.body
    const near =
      target instanceof Element &&
      (pane.contains(target) || target.closest("[data-tool-rail]") !== null)
    if (!loose && !near) return
    if (loose && document.querySelector('[role="dialog"], [role="menu"]') !== null) return
    const side = root.closest("[data-pane]") ?? document
    if (loose && key === "c" && side.querySelector("[data-decide]") !== null) return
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

  const scopeSwitch = (
    <ScopeSwitch
      scope={scope}
      turns={turns}
      uncommitted={AsyncResult.isSuccess(uncommitted) ? uncommitted.value.files.length : undefined}
      base={AsyncResult.isSuccess(commits) ? commits.value.base : null}
      onChoose={(choice) => chooseScope(session.id, choice)}
    />
  )
  if (moved && turn === undefined) {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-center px-3.5">{scopeSwitch}</div>
        <CheckoutMovedNote session={session} publication={publication.value} />
        {split && <div className="mt-auto">{footer}</div>}
      </div>
    )
  }

  const reviewOf = (file: FileDiff, at: number) => ({
    layout: diffLayout,
    viewed: states[at] === "viewed",
    changedAgain: states[at] === "changed",
    comments: commentsHere(file.filePath, placed, own),
    onViewedChange: (next: boolean) => mark(at, next, open.has(fileKey(file))),
    ...(pickable
      ? {
          picked: !excludedPaths.includes(file.filePath),
          onPickedChange: (next: boolean) => pick([file.filePath], next),
        }
      : {}),
    ...(writable && committable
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
    <>
      <AgentCommentsNote
        comments={waiting}
        onShow={showNext}
        onFixAll={
          onInsert === undefined || !writable
            ? undefined
            : () =>
                sendComments(
                  waiting.map(({ id, body, ...anchor }) => ({
                    ...anchor,
                    id,
                    body: FIX_THIS,
                    answers: { id, body },
                  })),
                )
        }
        onDismissAll={() =>
          dismissComments({
            payload: { sessionId: session.id, ids: waiting.map((each) => each.id) },
          })
        }
      />
      <ReviewNote
        comments={comments.length}
        stale={stale.size}
        onAdd={onInsert === undefined ? undefined : () => sendComments()}
        onDiscard={store.clear}
      />
    </>
  )
  const request = reviewRequest(scope, latestTurn(turns)?.messageId)
  const options = (
    <DiffOptions
      layout={diffLayout}
      ignoreWhitespace={ignoreWhitespace}
      onLayoutChange={(next) => setPreferences({ diffLayout: next })}
      onIgnoreWhitespaceChange={(next) => setPreferences({ ignoreWhitespace: next })}
      onAskReview={
        onInsert === undefined || !writable || request === undefined
          ? undefined
          : () => onInsert(request)
      }
      pickAll={
        split && pickable && allPaths.length > 0
          ? {
              picked: pickedCount === allPaths.length,
              onChange: (next) => pick(allPaths, next),
            }
          : undefined
      }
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
  const total = files.reduce(
    (sum, file) => {
      const { added, removed } = countChanges(file.hunks)
      return { added: sum.added + added, removed: sum.removed + removed }
    },
    { added: 0, removed: 0 },
  )
  const toolbar = (
    <div className="@container/toolbar flex h-10 shrink-0 items-center gap-2.5 border-b border-border/60 pr-2 pl-3.5">
      {!split && pickable && allPaths.length > 0 && (
        <Hint label={`${pickedCount} of ${plural(allPaths.length, "file")} in the next commit`}>
          <Checkbox
            checked={pickedCount === allPaths.length ? true : pickedCount > 0 && "indeterminate"}
            onCheckedChange={() => pick(allPaths, pickedCount < allPaths.length)}
            aria-label="Commit every file"
          />
        </Hint>
      )}
      {scopeSwitch}
      {files.length > 0 && (
        <span className="flex @max-[17rem]/toolbar:hidden">
          <ChangeCount {...total} />
        </span>
      )}
      <div className="ml-auto flex min-w-0 items-center gap-2">
        {files.length > 0 && (
          <span
            role="status"
            className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums"
          >
            {finished && (
              <CircleCheck aria-hidden="true" className="size-3.5 shrink-0 text-success" />
            )}
            <span className="truncate">
              {viewedCount} of {files.length} viewed
            </span>
          </span>
        )}
        {originals.size > 0 && options}
      </div>
    </div>
  )
  const nothing =
    originals.size > 0 ? (
      <PanelEmpty>Only whitespace changed, and it is hidden.</PanelEmpty>
    ) : turn !== undefined ? (
      <PanelEmpty>The files are the same as before the turn.</PanelEmpty>
    ) : committable ? (
      <PanelEmpty>
        No uncommitted changes on <code>{session.branch}</code>.
      </PanelEmpty>
    ) : (
      <PanelEmpty>
        <code>{session.branch}</code> has nothing new.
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
          <p role="alert" className="px-3.75 pb-3 text-2sm whitespace-pre-line text-destructive">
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
        <div className="flex w-85 shrink-0 flex-col border-r border-(--frame)">
          {toolbar}
          <ScrollArea className="min-h-0 flex-1">
            <ReviewList
              items={files.map((file, at) => ({
                key: fileKey(file),
                file,
                state: states[at] ?? "unviewed",
                comments: commentsHere(file.filePath, placed, own),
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
          {footer}
        </div>
        <div className="flex min-w-0 flex-1 flex-col [--comment-inset:--spacing(3.5)]">
          <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border/60 pr-2 pl-3.5">
            {current !== undefined && (
              <>
                <FilePath file={current} strong />
                {overlapOf(current)}
              </>
            )}
            {states[currentAt] === "changed" && <ChangedAgain className="ml-1" />}
            {current !== undefined && (
              <div className="ml-auto flex shrink-0 items-center gap-1">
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
                  committable={committable}
                  onClick={() => mark(currentAt, states[currentAt] !== "viewed", true)}
                />
              </div>
            )}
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
    <div ref={container} className="flex flex-col [--comment-inset:--spacing(3.5)]">
      {toolbar}
      {note}
      <AsyncView
        result={diff}
        errorTitle={turn === undefined ? "Could not read the worktree" : "The changes did not load"}
      >
        {(value) =>
          value.files.length === 0 ? (
            nothing
          ) : (
            <>
              {value.files.map((file, at) => {
                const key = fileKey(file)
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
                      viewedAction:
                        states[at] === "viewed" ? undefined : (
                          <ViewedButton
                            short
                            viewed={false}
                            next={followingOf(at)?.filePath}
                            committable={committable}
                            onClick={() => mark(at, true, true)}
                          />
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
            </>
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
  committable,
  short = false,
  onClick,
}: {
  readonly viewed: boolean
  readonly next: string | undefined
  readonly committable: boolean
  readonly short?: boolean
  readonly onClick: () => void
}) {
  const active = useIsActivePane()
  return (
    <Hint label={viewed ? "Mark as not viewed" : next === undefined ? undefined : `Next: ${next}`}>
      <Button
        variant="ghost"
        size="xs"
        className="-mr-1.5 shrink-0 gap-1.5 text-2sm text-foreground"
        aria-pressed={viewed}
        onClick={onClick}
      >
        {viewed && <CircleCheck className="text-success" />}
        {viewed || short || (next === undefined && !committable)
          ? "Viewed"
          : next === undefined
            ? "Viewed, write the commit"
            : "Viewed, next file"}
        <Kbd className={cn("@max-[20rem]/header:hidden", !active && "invisible")}>V</Kbd>
      </Button>
    </Hint>
  )
}
