import type { DiffHunk } from "@humanity/contracts"
import {
  currentLineNumbers,
  type DiffLine,
  hunkHeader,
  hunkReference,
  lineReference,
  splitRows,
  toDiffLines,
} from "@humanity/diff"
import { cn } from "cn"
import {
  AtSign,
  FileCode,
  MessageSquarePlus,
  Pencil,
  SquareArrowOutUpRight,
  Trash2,
} from "lucide-react"
import { Fragment, type ReactNode, useMemo, useState } from "react"
import { Textarea } from "@/components/ui/textarea"
import { type CodeToken, languageForPath, useHighlightedLines } from "@/lib/highlighter"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { editorUrl } from "@/lib/editor"
import { useExternalEditor } from "@/features/files/useExternalEditor"
import { type CodeMark, CodeLine } from "@/components/CodeLine"
import { type CommentAnchor, type ReviewComment, sameAnchor } from "./reviewComments.ts"
import { VsCodeIcon } from "./VsCodeIcon.tsx"
import { wordMarks } from "./wordMarks.ts"

export type DiffLayout = "unified" | "split"

const MARK_CLASS: Partial<Record<DiffLine["kind"], string>> = {
  add: "bg-diff-added-word shadow-[inset_0_-2px_0_var(--git-added)]",
  remove: "bg-diff-deleted-word shadow-[inset_0_-2px_0_var(--git-deleted)]",
}

const GUTTER_BUTTON =
  "flex h-5 w-6 items-center justify-center rounded-sm text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"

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
    <div className={cn("overflow-hidden rounded-md border bg-card", className)}>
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
  readonly add: (anchor: CommentAnchor, body: string) => void
  readonly update: (id: string, body: string) => void
  readonly remove: (id: string) => void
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
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={() => onOpenFile(line)}
          aria-label={`Open ${filePath} in Files`}
          title={`Open ${filePath}:${line} in Files`}
        >
          <FileCode />
        </Button>
      )}
      {editorRoot !== undefined && editor.template !== undefined && (
        <Button variant="ghost" size="icon-xs" asChild>
          <a
            href={editorUrl(editor.template, editorRoot, filePath, line)}
            aria-label={`Open ${filePath} in ${editor.name}`}
            title={`Open ${filePath} in ${editor.name}`}
          >
            <EditorIcon vscode={editor.vscode} />
          </a>
        </Button>
      )}
      {onReference !== undefined && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => onReference(hunkReference(filePath, hunk))}
          title="Reference this hunk in your next message"
        >
          <AtSign />
          Reference
        </Button>
      )}
    </>
  )
}

const PINNED_TO_VIEW = "sticky left-0 w-[100cqw] px-2"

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

  if (layout === "split") {
    return (
      <SplitLines
        rows={rows}
        tokens={tokens}
        marks={marks}
        filePath={filePath}
        comments={comments}
        writing={writing}
        setWriting={setWriting}
      />
    )
  }

  return (
    <ScrollArea orientation="horizontal" className="@container/hunk">
      <table className="w-full border-collapse font-mono text-xs leading-5">
        <tbody>
          {rows.map((row, position) => {
            const anchor = comments === undefined ? undefined : anchorOf(filePath, row)
            const attached =
              anchor === undefined
                ? []
                : (comments?.list ?? []).filter((comment) => sameAnchor(comment, anchor))
            const span =
              4 +
              (editorRoot === undefined && onOpenFile === undefined ? 0 : 1) +
              (onReference === undefined ? 0 : 1) +
              (comments === undefined ? 0 : 1)
            return (
              <Fragment key={position}>
                <tr className={cn("group/row", ROW_STYLES[row.kind])}>
                  {comments !== undefined && (
                    <td className="w-6 min-w-6 p-0 align-middle select-none">
                      {anchor !== undefined && (
                        <button
                          type="button"
                          onClick={() => setWriting(anchor)}
                          data-comment-line={row.kind}
                          className={GUTTER_BUTTON}
                          aria-label={`Comment on line ${anchor.line} for the agent`}
                          title="Comment on this line for the agent"
                        >
                          <MessageSquarePlus className="size-3" />
                        </button>
                      )}
                    </td>
                  )}
                  {(editorRoot !== undefined || onOpenFile !== undefined) && (
                    <OpenLineCell
                      root={editorRoot}
                      filePath={filePath}
                      line={current[position]}
                      onOpenFile={onOpenFile}
                    />
                  )}
                  {onReference !== undefined && (
                    <ReferenceCell
                      reference={lineReference(filePath, row)}
                      onReference={onReference}
                    />
                  )}
                  <LineNumber value={row.oldNumber} />
                  <LineNumber value={row.newNumber} />
                  <td
                    className={cn(
                      "w-5 px-1 text-center select-none",
                      row.kind === "add" && "text-git-added",
                      row.kind === "remove" && "text-git-deleted",
                    )}
                  >
                    {SIGN[row.kind]}
                  </td>
                  <td className="pr-4 whitespace-pre">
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
                </tr>
                {comments !== undefined &&
                  attached.map((comment) => (
                    <tr key={comment.id}>
                      <td colSpan={span} className="border-y bg-muted/40 py-2 font-sans">
                        <div className={PINNED_TO_VIEW}>
                          <CommentCard comment={comment} comments={comments} />
                        </div>
                      </td>
                    </tr>
                  ))}
                {comments !== undefined &&
                  anchor !== undefined &&
                  writing !== undefined &&
                  sameAnchor(writing, anchor) && (
                    <tr>
                      <td colSpan={span} className="border-y bg-muted/40 py-2 font-sans">
                        <div className={PINNED_TO_VIEW}>
                          <CommentEditor
                            initial=""
                            onCancel={() => setWriting(undefined)}
                            onSave={(body) => {
                              comments.add(anchor, body)
                              setWriting(undefined)
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  )}
              </Fragment>
            )
          })}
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
  writing,
  setWriting,
}: {
  readonly rows: ReadonlyArray<DiffLine>
  readonly tokens: ReadonlyArray<ReadonlyArray<CodeToken>> | undefined
  readonly marks: ReadonlyMap<number, ReadonlyArray<CodeMark>>
  readonly filePath: string
  readonly comments: LineComments | undefined
  readonly writing: CommentAnchor | undefined
  readonly setWriting: (anchor: CommentAnchor | undefined) => void
}) {
  const pairs = useMemo(() => splitRows(rows), [rows])
  const side = (position: number | undefined, which: "left" | "right") => {
    const row = position === undefined ? undefined : rows[position]
    if (row === undefined || position === undefined) {
      return (
        <>
          <td className="w-6 min-w-6 bg-muted/30 p-0" />
          <td className="w-10 min-w-10 border-r bg-muted/30" />
          <td className={cn("bg-muted/30", which === "left" && "border-r")} />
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
        <td className={cn("w-6 min-w-6 p-0 align-top select-none", tone)}>
          {anchor !== undefined && (
            <button
              type="button"
              onClick={() => setWriting(anchor)}
              data-comment-line={row.kind}
              className={GUTTER_BUTTON}
              aria-label={`Comment on line ${anchor.line} for the agent`}
              title="Comment on this line for the agent"
            >
              <MessageSquarePlus className="size-3" />
            </button>
          )}
        </td>
        <td
          className={cn(
            "w-10 min-w-10 border-r px-2 text-right align-top text-muted-foreground select-none",
            tone,
          )}
        >
          {which === "left" ? row.oldNumber : row.newNumber}
        </td>
        <td
          className={cn(
            "px-2 align-top break-all whitespace-pre-wrap",
            tone,
            which === "left" && "border-r",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "mr-1 select-none",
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
        </td>
      </>
    )
  }
  return (
    <table className="w-full table-fixed border-collapse font-mono text-xs leading-5">
      <colgroup>
        <col className="w-6" />
        <col className="w-10" />
        <col />
        <col className="w-6" />
        <col className="w-10" />
        <col />
      </colgroup>
      <tbody>
        {pairs.map(({ left, right }, index) => {
          const anchors = [left, right].flatMap((position) => {
            const row = position === undefined ? undefined : rows[position]
            const anchor = row === undefined ? undefined : anchorOf(filePath, row)
            return anchor === undefined ? [] : [anchor]
          })
          const attached =
            comments === undefined
              ? []
              : comments.list.filter((comment) =>
                  anchors.some((anchor) => sameAnchor(comment, anchor)),
                )
          const editing =
            writing !== undefined && anchors.some((anchor) => sameAnchor(writing, anchor))
          return (
            <Fragment key={index}>
              <tr className="group/row">
                {side(left, "left")}
                {side(right, "right")}
              </tr>
              {comments !== undefined &&
                attached.map((comment) => (
                  <tr key={comment.id}>
                    <td colSpan={6} className="border-y bg-muted/40 px-2 py-2 font-sans">
                      <CommentCard comment={comment} comments={comments} />
                    </td>
                  </tr>
                ))}
              {comments !== undefined && editing && writing !== undefined && (
                <tr>
                  <td colSpan={6} className="border-y bg-muted/40 px-2 py-2 font-sans">
                    <CommentEditor
                      initial=""
                      onCancel={() => setWriting(undefined)}
                      onSave={(body) => {
                        comments.add(writing, body)
                        setWriting(undefined)
                      }}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          )
        })}
      </tbody>
    </table>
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
    <div className="flex items-start gap-2 text-sm">
      <p className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere">{comment.body}</p>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={() => setEditing(true)}
        aria-label="Edit the comment"
        title="Edit"
      >
        <Pencil />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={() => comments.remove(comment.id)}
        aria-label="Delete the comment"
        title="Delete"
      >
        <Trash2 />
      </Button>
    </div>
  )
}

function CommentEditor({
  initial,
  onSave,
  onCancel,
}: {
  readonly initial: string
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
        placeholder="What should the agent do about this line?"
        className="min-h-16 text-sm"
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

function ReferenceCell({
  reference,
  onReference,
}: {
  readonly reference: string | undefined
  readonly onReference: (reference: string) => void
}) {
  return (
    <td className="w-6 min-w-6 p-0 align-middle select-none">
      {reference !== undefined && (
        <button
          type="button"
          onClick={() => onReference(reference)}
          className={GUTTER_BUTTON}
          aria-label={`Reference ${reference} in your next message`}
          title={`Reference ${reference} in your next message`}
        >
          <AtSign className="size-3" />
        </button>
      )}
    </td>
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

function OpenLineCell({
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
  if (line === undefined) return <td className="w-6 min-w-6 p-0" />
  return (
    <td className="w-6 min-w-6 p-0 align-middle select-none">
      {onOpenFile !== undefined ? (
        <button
          type="button"
          onClick={() => onOpenFile(line)}
          className={GUTTER_BUTTON}
          aria-label={`Open ${filePath}:${line} in Files`}
          title={`Open ${filePath}:${line} in Files`}
        >
          <FileCode className="size-3" />
        </button>
      ) : root !== undefined && editor.template !== undefined ? (
        <a
          href={editorUrl(editor.template, root, filePath, line)}
          className={GUTTER_BUTTON}
          aria-label={`Open ${filePath}:${line} in ${editor.name}`}
          title={`Open ${filePath}:${line} in ${editor.name}`}
        >
          <EditorIcon vscode={editor.vscode} className="size-3" />
        </a>
      ) : null}
    </td>
  )
}

function LineNumber({ value }: { readonly value: number | undefined }) {
  return (
    <td className="w-10 min-w-10 border-r px-2 text-right text-muted-foreground select-none">
      {value ?? ""}
    </td>
  )
}
