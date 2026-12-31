import type { AgentComment, DiffHunk } from "@humanity/contracts"
import {
  currentLineNumbers,
  type DiffLine,
  hunkHeader,
  hunkReference,
  lineReference,
  splitRows,
  toDiffLines,
} from "@humanity/diff"
import { useVirtualizer } from "@tanstack/react-virtual"
import { cn } from "cn"
import {
  AtSign,
  CornerDownRight,
  FileCode,
  MessageSquarePlus,
  Pencil,
  SquareArrowOutUpRight,
  Trash2,
} from "lucide-react"
import { Fragment, type ReactNode, useCallback, useLayoutEffect, useMemo, useState } from "react"
import { Hint, LineHint } from "@/components/Hint"
import { Textarea } from "@/components/ui/textarea"
import { type CodeToken, languageForPath, useHighlightedLines } from "@/lib/highlighter"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { editorUrl } from "@/lib/editor"
import { Markdown } from "@/features/chat/Markdown"
import { useExternalEditor } from "@/features/files/useExternalEditor"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { type CodeMark, CodeLine } from "@/components/CodeLine"
import { FIX_THIS } from "./agentComments.ts"
import { type CommentAnchor, type ReviewComment, sameAnchor } from "./reviewComments.ts"
import { VsCodeIcon } from "./VsCodeIcon.tsx"
import { wordMarks } from "./wordMarks.ts"

export type DiffLayout = "unified" | "split"

const MARK_CLASS: Partial<Record<DiffLine["kind"], string>> = {
  add: "bg-diff-added-word shadow-[inset_0_-2px_0_var(--git-added)]",
  remove: "bg-diff-deleted-word shadow-[inset_0_-2px_0_var(--git-deleted)]",
}

const LINE_ACTIONS =
  "absolute top-0 right-1 flex h-5 rounded-md bg-popover opacity-0 ring-1 ring-border/60 group-hover/row:opacity-100 has-focus-visible:opacity-100"

const LINE_ACTION =
  "flex h-5 w-6 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"

const MIN_DIGITS = 3

const ROW_STYLES: Record<DiffLine["kind"], string> = {
  add: "bg-diff-added",
  remove: "bg-diff-deleted",
  context: "",
  meta: "text-muted-foreground italic",
}

const SIGN: Record<DiffLine["kind"], string> = { add: "+", remove: "-", context: " ", meta: "" }

export function HunkView({
  hunk,
  filePath,
  actions,
  footer,
  onReference,
  editorRoot,
  onOpenFile,
  className,
  comments,
}: {
  readonly hunk: DiffHunk
  readonly filePath: string
  readonly actions?: ReactNode
  readonly footer?: ReactNode
  readonly onReference?: ((reference: string) => void) | undefined
  readonly editorRoot?: string | undefined
  readonly onOpenFile?: ((line: number) => void) | undefined
  readonly className?: string
  readonly comments?: LineComments | undefined
}) {
  return (
    <div className={cn("well overflow-hidden smooth-12", className)}>
      <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-3 py-1.5">
        <code className="font-mono text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Hunk {hunk.index}</span> {hunkHeader(hunk)}
        </code>
        {(actions !== undefined ||
          onReference !== undefined ||
          editorRoot !== undefined ||
          onOpenFile !== undefined) && (
          <div className="flex items-center gap-1">
            <HunkButtons
              hunk={hunk}
              filePath={filePath}
              onReference={onReference}
              editorRoot={editorRoot}
              onOpenFile={onOpenFile}
            />
            {actions}
          </div>
        )}
      </div>
      <HunkLines
        hunk={hunk}
        filePath={filePath}
        onReference={onReference}
        editorRoot={editorRoot}
        onOpenFile={onOpenFile}
        comments={comments}
      />
      {footer}
    </div>
  )
}

export interface LineComments {
  readonly list: ReadonlyArray<ReviewComment>
  readonly add?: ((anchor: CommentAnchor, body: string) => void) | undefined
  readonly update: (id: string, body: string) => void
  readonly remove: (id: string) => void
  readonly fromAgent?: ReadonlyArray<AgentComment> | undefined
  readonly answer?: ((comment: AgentComment, body: string) => void) | undefined
  readonly dismiss?: ((id: string) => void) | undefined
}

interface HunkLinkProps {
  readonly layout?: DiffLayout | undefined
  readonly hunk: DiffHunk
  readonly filePath: string
  readonly onReference?: ((reference: string) => void) | undefined
  readonly editorRoot?: string | undefined
  readonly onOpenFile?: ((line: number) => void) | undefined
  readonly comments?: LineComments | undefined
}

export const anchorOf = (filePath: string, row: DiffLine): CommentAnchor | undefined =>
  row.kind === "meta"
    ? undefined
    : row.kind === "remove"
      ? row.oldNumber === undefined
        ? undefined
        : { path: filePath, side: "old", line: row.oldNumber, lineText: row.text }
      : row.newNumber === undefined
        ? undefined
        : { path: filePath, side: "new", line: row.newNumber, lineText: row.text }

export function HunkButtons({
  hunk,
  filePath,
  onReference,
  editorRoot,
  onOpenFile,
}: HunkLinkProps) {
  const editor = useExternalEditor()
  const line = Math.max(1, hunk.newStart)
  return (
    <>
      {onOpenFile !== undefined && (
        <Hint label={`Open ${filePath}:${line} in Files`}>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => onOpenFile(line)}
            aria-label={`Open ${filePath} in Files`}
          >
            <FileCode />
          </Button>
        </Hint>
      )}
      {editorRoot !== undefined && editor.template !== undefined && (
        <Hint label={`Open ${filePath} in ${editor.name}`}>
          <Button variant="ghost" size="icon-xs" asChild>
            <a
              href={editorUrl(editor.template, editorRoot, filePath, line)}
              aria-label={`Open ${filePath} in ${editor.name}`}
            >
              <EditorIcon vscode={editor.vscode} />
            </a>
          </Button>
        </Hint>
      )}
      {onReference !== undefined && (
        <Hint label="Add to message">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => onReference(hunkReference(filePath, hunk))}
          >
            <AtSign />
            Reference
          </Button>
        </Hint>
      )}
    </>
  )
}

const COMMENT_INSET = "px-[var(--comment-inset,--spacing(2.5))]"

const PINNED_TO_VIEW = cn("sticky left-0 w-[100cqw]", COMMENT_INSET)

const VIRTUALIZE_THRESHOLD = 120
const DIFF_ROW_HEIGHT = 20
const DIFF_OVERSCAN = 25

type AnchorKey = string
const anchorKeyOf = (anchor: Pick<CommentAnchor, "path" | "side" | "line">): AnchorKey =>
  `${anchor.path}\u0000${anchor.side}\u0000${anchor.line}`

interface AnchorComments {
  readonly said: Array<AgentComment>
  readonly own: Array<ReviewComment>
}

const indexLineComments = (
  comments: LineComments | undefined,
): ReadonlyMap<AnchorKey, AnchorComments> => {
  const map = new Map<AnchorKey, AnchorComments>()
  if (comments === undefined) return map
  for (const comment of comments.fromAgent ?? []) {
    const key = anchorKeyOf(comment)
    let entry = map.get(key)
    if (entry === undefined) {
      entry = { said: [], own: [] }
      map.set(key, entry)
    }
    entry.said.push(comment)
  }
  for (const comment of comments.list) {
    const key = anchorKeyOf(comment)
    let entry = map.get(key)
    if (entry === undefined) {
      entry = { said: [], own: [] }
      map.set(key, entry)
    }
    entry.own.push(comment)
  }
  return map
}

const findVerticalScroller = (element: HTMLElement | null): HTMLElement | null => {
  let parent = element?.parentElement ?? null
  while (parent !== null) {
    const style = getComputedStyle(parent)
    if (style.overflowY === "auto" || style.overflowY === "scroll") return parent
    parent = parent.parentElement
  }
  return null
}

const offsetWithin = (element: HTMLElement, ancestor: HTMLElement): number => {
  const elRect = element.getBoundingClientRect()
  const ancRect = ancestor.getBoundingClientRect()
  return elRect.top - ancRect.top + ancestor.scrollTop
}

const useHunkVirtualizer = (count: number) => {
  const enabled = count >= VIRTUALIZE_THRESHOLD
  const [table, setTable] = useState<HTMLTableElement | null>(null)
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const [scrollMargin, setScrollMargin] = useState(0)

  const attachTable = useCallback(
    (node: HTMLTableElement | null) => {
      setTable(node)
      if (!enabled || node === null) {
        setScroller(null)
        setScrollMargin(0)
        return
      }
      const parent = findVerticalScroller(node)
      setScroller(parent)
      setScrollMargin(parent === null ? 0 : offsetWithin(node, parent))
    },
    [enabled],
  )

  useLayoutEffect(() => {
    if (!enabled || table === null || scroller === null || typeof ResizeObserver === "undefined") {
      return
    }
    const observer = new ResizeObserver(() => setScrollMargin(offsetWithin(table, scroller)))
    if (scroller.firstElementChild !== null) observer.observe(scroller.firstElementChild)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [enabled, table, scroller])

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: enabled && scroller !== null ? count : 0,
    getScrollElement: () => scroller,
    estimateSize: () => DIFF_ROW_HEIGHT,
    overscan: DIFF_OVERSCAN,
    scrollMargin,
  })

  const active = enabled && scroller !== null
  const items = active ? virtualizer.getVirtualItems() : undefined
  const topPad =
    active && items !== undefined && items.length > 0
      ? Math.max(0, items[0]!.start - scrollMargin)
      : 0
  const bottomPad =
    active && items !== undefined && items.length > 0
      ? Math.max(0, virtualizer.getTotalSize() - (items.at(-1)!.end - scrollMargin))
      : 0

  return {
    attachTable,
    active,
    items,
    topPad,
    bottomPad,
    measureElement: virtualizer.measureElement,
  }
}

export function HunkLines({
  hunk,
  filePath,
  onReference,
  editorRoot,
  onOpenFile,
  comments,
  layout = "unified",
}: HunkLinkProps) {
  const [writing, setWriting] = useState<CommentAnchor>()
  const rows = useMemo(() => toDiffLines(hunk), [hunk])
  const current = useMemo(() => currentLineNumbers(rows), [rows])
  const texts = useMemo(() => rows.map((row) => row.text), [rows])
  const marks = useMemo(() => wordMarks(rows), [rows])
  const tokens = useHighlightedLines(texts, languageForPath(filePath))
  const indexedComments = useMemo(() => indexLineComments(comments), [comments])
  const writingKey = writing === undefined ? undefined : anchorKeyOf(writing)
  const gutter = useMemo(() => {
    const digits = rows.map((row) => String(row.newNumber ?? row.oldNumber ?? "").length)
    return `calc(${Math.max(MIN_DIGITS, ...digits)}ch + 0.625rem)`
  }, [rows])

  const { attachTable, active, items, topPad, bottomPad, measureElement } = useHunkVirtualizer(
    layout === "unified" ? rows.length : 0,
  )

  if (layout === "split") {
    return (
      <SplitLines
        rows={rows}
        tokens={tokens}
        marks={marks}
        filePath={filePath}
        comments={comments}
        indexedComments={indexedComments}
        writing={writing}
        writingKey={writingKey}
        setWriting={setWriting}
        gutter={gutter}
      />
    )
  }

  const opens = editorRoot !== undefined || onOpenFile !== undefined
  const writes = comments?.add !== undefined
  const acts = writes || opens || onReference !== undefined
  const span = acts ? 4 : 3

  const renderRow = (position: number, measure?: (node: Element | null) => void) => {
    const row = rows[position]!
    const anchor = comments === undefined ? undefined : anchorOf(filePath, row)
    const key = anchor === undefined ? undefined : anchorKeyOf(anchor)
    const hasRowComments =
      key !== undefined &&
      (indexedComments.has(key) || (writingKey !== undefined && writingKey === key))
    return (
      <Fragment key={position}>
        <tr
          ref={measure}
          data-index={measure === undefined ? undefined : position}
          className={cn("group/row", ROW_STYLES[row.kind])}
        >
          <td
            style={{ width: gutter, minWidth: gutter }}
            className="p-0 text-right text-muted-foreground select-none"
          >
            {row.newNumber ?? row.oldNumber ?? ""}
          </td>
          <td
            className={cn(
              "w-6 min-w-6 p-0 text-center select-none",
              row.kind === "add" && "text-git-added",
              row.kind === "remove" && "text-git-deleted",
            )}
          >
            {SIGN[row.kind]}
          </td>
          <td className="w-full pr-4 whitespace-pre">
            {row.kind === "meta" ? (
              row.text
            ) : (
              <CodeLine
                text={row.text}
                tokens={tokens?.[position]}
                marks={marks.get(position)}
                markClassName={MARK_CLASS[row.kind]}
              />
            )}
          </td>
          {acts && (
            <td className="sticky right-0 p-0 select-none">
              <div className={LINE_ACTIONS}>
                {writes && anchor !== undefined && (
                  <LineHint label="Comment">
                    <button
                      type="button"
                      onClick={() => setWriting(anchor)}
                      data-comment-line={row.kind}
                      className={LINE_ACTION}
                      aria-label={`Comment on line ${anchor.line} for the agent`}
                    >
                      <MessageSquarePlus className="size-3" />
                    </button>
                  </LineHint>
                )}
                {opens && (
                  <OpenLine
                    root={editorRoot}
                    filePath={filePath}
                    line={current[position]}
                    onOpenFile={onOpenFile}
                  />
                )}
                {onReference !== undefined && (
                  <ReferenceLine
                    reference={lineReference(filePath, row)}
                    onReference={onReference}
                  />
                )}
              </div>
            </td>
          )}
        </tr>
        {comments !== undefined && anchor !== undefined && hasRowComments && (
          <CommentRows
            comments={comments}
            indexedComments={indexedComments}
            anchors={[anchor]}
            writing={writing}
            onWritten={() => setWriting(undefined)}
            span={span}
            className={PINNED_TO_VIEW}
          />
        )}
      </Fragment>
    )
  }

  return (
    <ScrollArea orientation="horizontal" className="@container/hunk">
      <table ref={attachTable} className="w-full border-collapse font-mono text-xs leading-5">
        <tbody>
          {active && items !== undefined ? (
            <>
              {topPad > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={span} style={{ height: topPad, padding: 0 }} />
                </tr>
              )}
              {items.map((item) => renderRow(item.index, measureElement))}
              {bottomPad > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={span} style={{ height: bottomPad, padding: 0 }} />
                </tr>
              )}
            </>
          ) : (
            rows.map((_, position) => renderRow(position))
          )}
        </tbody>
      </table>
    </ScrollArea>
  )
}

function SplitLines({
  rows,
  tokens,
  marks,
  filePath,
  comments,
  indexedComments,
  writing,
  writingKey,
  setWriting,
  gutter,
}: {
  readonly rows: ReadonlyArray<DiffLine>
  readonly tokens: ReadonlyArray<ReadonlyArray<CodeToken>> | undefined
  readonly marks: ReadonlyMap<number, ReadonlyArray<CodeMark>>
  readonly filePath: string
  readonly comments: LineComments | undefined
  readonly indexedComments: ReadonlyMap<AnchorKey, AnchorComments>
  readonly writing: CommentAnchor | undefined
  readonly writingKey: AnchorKey | undefined
  readonly setWriting: (anchor: CommentAnchor | undefined) => void
  readonly gutter: string
}) {
  const pairs = useMemo(() => splitRows(rows), [rows])
  const { attachTable, active, items, topPad, bottomPad, measureElement } = useHunkVirtualizer(
    pairs.length,
  )
  const side = (position: number | undefined, which: "left" | "right") => {
    const row = position === undefined ? undefined : rows[position]
    if (row === undefined || position === undefined) {
      return (
        <>
          <td className="bg-muted/30 p-0" />
          <td className={cn("bg-muted/30 p-0", which === "left" && "border-r")} />
        </>
      )
    }
    const tone =
      row.kind === "remove" ? ROW_STYLES.remove : row.kind === "add" ? ROW_STYLES.add : ""
    const anchor =
      comments === undefined || (which === "left" && row.kind === "context")
        ? undefined
        : anchorOf(filePath, row)
    return (
      <>
        <td className={cn("p-0 text-right align-top text-muted-foreground select-none", tone)}>
          {which === "left" ? row.oldNumber : row.newNumber}
        </td>
        <td
          className={cn(
            "relative py-0 pr-3 pl-6 align-top wrap-anywhere whitespace-pre-wrap",
            tone,
            which === "left" && "border-r",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "absolute top-0 left-0 w-6 text-center select-none",
              row.kind === "add" && "text-git-added",
              row.kind === "remove" && "text-git-deleted",
            )}
          >
            {SIGN[row.kind]}
          </span>
          {row.kind === "meta" ? (
            row.text
          ) : (
            <CodeLine
              text={row.text}
              tokens={tokens?.[position]}
              marks={marks.get(position)}
              markClassName={MARK_CLASS[row.kind]}
            />
          )}
          {comments?.add !== undefined && anchor !== undefined && (
            <div className={cn(LINE_ACTIONS, "whitespace-normal select-none")}>
              <LineHint label="Comment">
                <button
                  type="button"
                  onClick={() => setWriting(anchor)}
                  data-comment-line={row.kind}
                  className={LINE_ACTION}
                  aria-label={`Comment on line ${anchor.line} for the agent`}
                >
                  <MessageSquarePlus className="size-3" />
                </button>
              </LineHint>
            </div>
          )}
        </td>
      </>
    )
  }

  const renderPair = (index: number, measure?: (node: Element | null) => void) => {
    const { left, right } = pairs[index]!
    const anchors: Array<CommentAnchor> = []
    let hasPairComments = false
    if (comments !== undefined) {
      for (const position of [left, right]) {
        const row = position === undefined ? undefined : rows[position]
        const anchor = row === undefined ? undefined : anchorOf(filePath, row)
        if (anchor === undefined) continue
        anchors.push(anchor)
        const key = anchorKeyOf(anchor)
        if (indexedComments.has(key) || (writingKey !== undefined && writingKey === key)) {
          hasPairComments = true
        }
      }
    }
    return (
      <Fragment key={index}>
        <tr
          ref={measure}
          data-index={measure === undefined ? undefined : index}
          className="group/row"
        >
          {side(left, "left")}
          {side(right, "right")}
        </tr>
        {comments !== undefined && hasPairComments && (
          <CommentRows
            comments={comments}
            indexedComments={indexedComments}
            anchors={anchors}
            writing={writing}
            onWritten={() => setWriting(undefined)}
            span={4}
            className={COMMENT_INSET}
          />
        )}
      </Fragment>
    )
  }

  return (
    <table
      ref={attachTable}
      className="w-full table-fixed border-collapse font-mono text-xs leading-5"
    >
      <colgroup>
        <col style={{ width: gutter }} />
        <col />
        <col style={{ width: gutter }} />
        <col />
      </colgroup>
      <tbody>
        {active && items !== undefined ? (
          <>
            {topPad > 0 && (
              <tr aria-hidden="true">
                <td colSpan={4} style={{ height: topPad, padding: 0 }} />
              </tr>
            )}
            {items.map((item) => renderPair(item.index, measureElement))}
            {bottomPad > 0 && (
              <tr aria-hidden="true">
                <td colSpan={4} style={{ height: bottomPad, padding: 0 }} />
              </tr>
            )}
          </>
        ) : (
          pairs.map((_, index) => renderPair(index))
        )}
      </tbody>
    </table>
  )
}

function CommentRows({
  comments,
  indexedComments,
  anchors,
  writing,
  onWritten,
  span,
  className,
}: {
  readonly comments: LineComments
  readonly indexedComments: ReadonlyMap<AnchorKey, AnchorComments>
  readonly anchors: ReadonlyArray<CommentAnchor>
  readonly writing: CommentAnchor | undefined
  readonly onWritten: () => void
  readonly span: number
  readonly className: string
}) {
  const said: Array<AgentComment> = []
  const own: Array<ReviewComment> = []
  const seenKeys = new Set<AnchorKey>()
  for (const anchor of anchors) {
    const key = anchorKeyOf(anchor)
    if (seenKeys.has(key)) continue
    seenKeys.add(key)
    const entry = indexedComments.get(key)
    if (entry === undefined) continue
    said.push(...entry.said)
    own.push(...entry.own)
  }
  const isHere = (anchor: CommentAnchor) => anchors.some((each) => sameAnchor(anchor, each))
  const answersTo = (id: string) => own.filter((comment) => comment.answers?.id === id)
  const loose = own.filter((comment) => !said.some((each) => each.id === comment.answers?.id))
  const row = (key: string, content: ReactNode) => (
    <tr key={key}>
      <td colSpan={span} className="border-y bg-muted/40 py-2 font-sans">
        <div className={className}>{content}</div>
      </td>
    </tr>
  )
  const ownRow = (comment: ReviewComment) =>
    row(comment.id, <CommentCard comment={comment} comments={comments} />)
  return (
    <>
      {said.flatMap((comment) => {
        const answers = answersTo(comment.id)
        return [
          row(
            comment.id,
            <AgentCommentCard
              comment={comment}
              comments={comments}
              answered={answers.length > 0}
            />,
          ),
          ...answers.map(ownRow),
        ]
      })}
      {loose.map(ownRow)}
      {comments.add !== undefined &&
        writing !== undefined &&
        isHere(writing) &&
        row(
          "writing",
          <CommentEditor
            initial=""
            onCancel={onWritten}
            onSave={(body) => {
              comments.add?.(writing, body)
              onWritten()
            }}
          />,
        )}
    </>
  )
}

const CARD_ICON = "flex h-5 shrink-0 items-center"

function AgentCommentCard({
  comment,
  comments: { answer, dismiss },
  answered,
}: {
  readonly comment: AgentComment
  readonly comments: LineComments
  readonly answered: boolean
}) {
  const [replying, setReplying] = useState(false)
  return (
    <div
      data-agent-comment={comment.id}
      tabIndex={-1}
      className="flex items-start gap-2 outline-none"
    >
      <span className={CARD_ICON}>
        <ProviderIcon provider={comment.provider} className="size-3.5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Markdown text={comment.body} size="note" />
        {replying && answer !== undefined ? (
          <CommentEditor
            initial=""
            placeholder="Answer it, or say what to do instead"
            onCancel={() => setReplying(false)}
            onSave={(body) => {
              answer(comment, body)
              setReplying(false)
            }}
          />
        ) : (
          !answered && (
            <div className="-ml-2 flex items-center gap-0.5">
              {answer !== undefined && (
                <>
                  <Hint label="Sent with your next message">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="text-foreground"
                      onClick={() => answer(comment, FIX_THIS)}
                    >
                      Fix this
                    </Button>
                  </Hint>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="text-muted-foreground"
                    onClick={() => setReplying(true)}
                  >
                    Reply
                  </Button>
                </>
              )}
              {dismiss !== undefined && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="text-muted-foreground"
                  onClick={() => dismiss(comment.id)}
                >
                  Dismiss
                </Button>
              )}
            </div>
          )
        )}
      </div>
    </div>
  )
}

function CommentCard({
  comment,
  comments,
}: {
  readonly comment: ReviewComment
  readonly comments: LineComments
}) {
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <CommentEditor
        initial={comment.body}
        onCancel={() => setEditing(false)}
        onSave={(body) => {
          comments.update(comment.id, body)
          setEditing(false)
        }}
      />
    )
  }
  return (
    <div className="flex items-start gap-2 text-2sm">
      {comment.answers !== undefined && (
        <span className={CARD_ICON}>
          <CornerDownRight aria-label="Your answer" className="size-3.5 text-muted-foreground" />
        </span>
      )}
      <p className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere">{comment.body}</p>
      <Hint label="Edit">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={() => setEditing(true)}
          aria-label="Edit the comment"
        >
          <Pencil />
        </Button>
      </Hint>
      <Hint label="Delete">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={() => comments.remove(comment.id)}
          aria-label="Delete the comment"
        >
          <Trash2 />
        </Button>
      </Hint>
    </div>
  )
}

function CommentEditor({
  initial,
  placeholder = "What should the agent do about this line?",
  onSave,
  onCancel,
}: {
  readonly initial: string
  readonly placeholder?: string
  readonly onSave: (body: string) => void
  readonly onCancel: () => void
}) {
  const [body, setBody] = useState(initial)
  const save = () => {
    if (body.trim() !== "") onSave(body.trim())
  }
  return (
    <div className="flex flex-col gap-2">
      <Textarea
        autoFocus
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            save()
          }
          if (event.key === "Escape") {
            event.preventDefault()
            onCancel()
          }
        }}
        placeholder={placeholder}
        className="min-h-16"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" size="xs" disabled={body.trim() === ""} onClick={save}>
          Save comment
        </Button>
      </div>
    </div>
  )
}

function ReferenceLine({
  reference,
  onReference,
}: {
  readonly reference: string | undefined
  readonly onReference: (reference: string) => void
}) {
  if (reference === undefined) return null
  return (
    <LineHint label="Add to message">
      <button
        type="button"
        onClick={() => onReference(reference)}
        className={LINE_ACTION}
        aria-label={`Reference ${reference} in your next message`}
      >
        <AtSign className="size-3" />
      </button>
    </LineHint>
  )
}

export function EditorIcon({
  vscode,
  className,
}: {
  readonly vscode: boolean
  readonly className?: string
}) {
  return vscode ? (
    <VsCodeIcon className={className} />
  ) : (
    <SquareArrowOutUpRight className={className} />
  )
}

function OpenLine({
  root,
  filePath,
  line,
  onOpenFile,
}: {
  readonly root: string | undefined
  readonly filePath: string
  readonly line: number | undefined
  readonly onOpenFile: ((line: number) => void) | undefined
}) {
  const editor = useExternalEditor()
  if (line === undefined) return null
  if (onOpenFile !== undefined) {
    return (
      <LineHint label={`Open ${filePath}:${line} in Files`}>
        <button
          type="button"
          onClick={() => onOpenFile(line)}
          className={LINE_ACTION}
          aria-label={`Open ${filePath}:${line} in Files`}
        >
          <FileCode className="size-3" />
        </button>
      </LineHint>
    )
  }
  if (root === undefined || editor.template === undefined) return null
  return (
    <LineHint label={`Open ${filePath}:${line} in ${editor.name}`}>
      <a
        href={editorUrl(editor.template, root, filePath, line)}
        className={LINE_ACTION}
        aria-label={`Open ${filePath}:${line} in ${editor.name}`}
      >
        <EditorIcon vscode={editor.vscode} className="size-3" />
      </a>
    </LineHint>
  )
}
