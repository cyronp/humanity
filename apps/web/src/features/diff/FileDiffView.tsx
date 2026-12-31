import type { FileDiff } from "@humanity/contracts"
import { countChanges, hunkHeader, hunkReference } from "@humanity/diff"
import { cn } from "cn"
import {
  AtSign,
  ChevronsUpDown,
  Circle,
  CircleCheck,
  Ellipsis,
  FileCode,
  FileDiff as FileDiffIcon,
  FileMinus,
  FilePlus,
  FileSymlink,
  MessageSquareText,
  Undo2,
} from "lucide-react"
import type { DiffHunk } from "@humanity/contracts"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useExternalEditor } from "@/features/files/useExternalEditor"
import { editorUrl } from "@/lib/editor"
import { type ReactNode, useState } from "react"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { FileTypeIcon } from "@/features/chat/FileTypeIcon"
import { FILE_STATUS, FileStatusLetter } from "./FileStatus.tsx"
import {
  type DiffLayout,
  EditorIcon,
  HunkButtons,
  HunkLines,
  type LineComments,
} from "./HunkView.tsx"
import { EXPAND } from "@/components/motion/Expand"

export interface FileReview {
  readonly layout?: DiffLayout | undefined
  readonly viewed?: boolean | undefined
  readonly changedAgain?: boolean | undefined
  readonly comments?: { readonly count: number; readonly title: string } | undefined
  readonly viewedAction?: ReactNode
  readonly onViewedChange?: ((viewed: boolean) => void) | undefined
  readonly picked?: boolean | undefined
  readonly onPickedChange?: ((picked: boolean) => void) | undefined
  readonly onDiscardFile?: (() => void) | undefined
  readonly onDiscardHunk?: ((hunk: DiffHunk) => void) | undefined
  readonly onExpandContext?: (() => void) | undefined
}

const ICON = {
  create: FilePlus,
  modify: FileDiffIcon,
  delete: FileMinus,
  rename: FileSymlink,
} as const

export function ChangeCount({
  added,
  removed,
}: {
  readonly added: number
  readonly removed: number
}) {
  return (
    <span className="shrink-0 font-mono text-xs whitespace-nowrap">
      <span className="text-git-added">+{added}</span>{" "}
      <span className="text-git-deleted">−{removed}</span>
    </span>
  )
}

export const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1)

export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1)

export function ChangedAgain({ className }: { readonly className?: string }) {
  return (
    <span
      className={cn("flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap", className)}
      title="Changed since you viewed it"
    >
      <span aria-hidden className="size-1.5 rounded-full bg-foreground" />
      <span className="@max-md/header:sr-only">Changed again</span>
    </span>
  )
}

export function CommentCount({ count, title }: { readonly count: number; readonly title: string }) {
  return (
    <span
      className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums"
      title={title}
    >
      <MessageSquareText aria-hidden className="size-3" />
      {count}
      <span className="sr-only">{count === 1 ? "comment" : "comments"}</span>
    </span>
  )
}

export function FilePath({
  file,
  strong = false,
}: {
  readonly file: FileDiff
  readonly strong?: boolean
}) {
  return (
    <>
      <code
        className={cn("flex min-w-0 font-mono text-xs", file.kind === "delete" && "line-through")}
        title={file.filePath}
      >
        <span className="min-w-0 shrink-[999] truncate text-muted-foreground @max-[18rem]/header:hidden">
          {folderOf(file.filePath)}
        </span>
        <span className={cn("min-w-0 truncate", strong && "font-semibold")}>
          {nameOf(file.filePath)}
        </span>
      </code>
      {file.previousPath !== undefined && (
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          from <code>{file.previousPath}</code>
        </span>
      )}
      <ChangeCount {...countChanges(file.hunks)} />
    </>
  )
}

export interface DiffLinks {
  readonly filePath: string
  readonly onReference?: ((reference: string) => void) | undefined
  readonly editorRoot?: string | undefined
  readonly onOpenFile?: ((line: number) => void) | undefined
}

export const diffLinks = (
  file: FileDiff,
  {
    onReference,
    editorRoot,
    onOpenFile,
  }: {
    readonly onReference?: ((reference: string) => void) | undefined
    readonly editorRoot?: string | undefined
    readonly onOpenFile?: ((path: string, line: number) => void) | undefined
  },
): DiffLinks => ({
  filePath: file.filePath,
  onReference,
  editorRoot: file.kind === "delete" ? undefined : editorRoot,
  onOpenFile:
    onOpenFile === undefined || file.kind === "delete"
      ? undefined
      : (line: number) => onOpenFile(file.filePath, line),
})

const SHORT_LINES = 200

const isShort = (file: FileDiff): boolean =>
  file.hunks.reduce((total, hunk) => total + hunk.lines.length, 0) <= SHORT_LINES

export function FileDiffView({
  file,
  onReference,
  editorRoot,
  open: openProp,
  onOpenChange,
  headerActions,
  notice,
  flat = false,
  comments,
  onOpenFile,
  review,
}: {
  readonly review?: FileReview | undefined
  readonly onOpenFile?: ((path: string, line: number) => void) | undefined
  readonly comments?: LineComments | undefined
  readonly file: FileDiff
  readonly flat?: boolean
  readonly headerActions?: ReactNode
  readonly notice?: ReactNode
  readonly onReference?: ((reference: string) => void) | undefined
  readonly editorRoot?: string | undefined
  readonly open?: boolean | undefined
  readonly onOpenChange?: ((open: boolean) => void) | undefined
}) {
  const [openHere, setOpenHere] = useState(false)
  const [toggled, setToggled] = useState(false)
  const open = openProp ?? openHere
  const setOpen = (next: boolean) => {
    setToggled(true)
    setOpenHere(next)
    onOpenChange?.(next)
  }
  const Icon = ICON[file.kind]
  const links = diffLinks(file, { onReference, editorRoot, onOpenFile })

  return (
    <Collapsible open={open} onOpenChange={setOpen} asChild>
      <section
        className={cn("group/file", !flat && "overflow-hidden rounded-md border bg-card")}
        aria-label={`Changes to ${file.filePath}`}
      >
        <header
          data-diff-anchor="file"
          tabIndex={-1}
          className={cn(
            "group/header @container/header flex items-center gap-2.5 outline-none",
            flat
              ? "min-h-9 border-b border-border/60 bg-background px-3.5 hover:bg-[color-mix(in_oklab,var(--foreground)_4%,var(--background))] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              : "bg-muted/50 px-3 py-1.5 group-data-[state=open]/file:border-b focus-visible:bg-accent/60",
            flat &&
              review !== undefined &&
              "group-data-[state=open]/file:sticky group-data-[state=open]/file:top-0 group-data-[state=open]/file:z-10",
          )}
        >
          {review?.onPickedChange !== undefined && (
            <PickToggle
              filePath={file.filePath}
              picked={review.picked === true}
              onChange={review.onPickedChange}
            />
          )}
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className={cn(
                "flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                flat ? "py-2" : "-my-1.5 py-1.5",
                review?.onPickedChange === undefined && (flat ? "-ml-3.5 pl-3.5" : "-ml-3 pl-3"),
                review?.viewed === true && "text-muted-foreground",
              )}
              aria-label={`${open ? "Hide" : "Show"} the changes to ${file.filePath}`}
            >
              {flat ? (
                <FileTypeIcon path={file.filePath} className="size-3.5" />
              ) : (
                <Icon
                  aria-label={FILE_STATUS[file.kind].label}
                  className={`size-4 shrink-0 ${FILE_STATUS[file.kind].color}`}
                />
              )}
              <FilePath file={file} strong={flat && open} />
              {flat && file.kind !== "modify" && <FileStatusLetter kind={file.kind} />}
              {review?.comments !== undefined && <CommentCount {...review.comments} />}
              {review?.changedAgain === true && <ChangedAgain className="ml-auto" />}
            </button>
          </CollapsibleTrigger>
          <div className={cn("flex shrink-0 items-center gap-1", flat && UNFOLD)}>
            {headerActions}
            <FileActions file={file} links={links} onDiscard={review?.onDiscardFile} />
          </div>
          {notice}
          {open && review?.viewedAction !== undefined
            ? review.viewedAction
            : review?.onViewedChange !== undefined && (
                <ViewedToggle
                  filePath={file.filePath}
                  viewed={review.viewed === true}
                  onChange={review.onViewedChange}
                />
              )}
        </header>
        <CollapsibleContent
          className={cn(
            isShort(file) ? EXPAND : "animate-in duration-150 ease-out fade-in-0",
            !toggled && "data-open:animate-none",
            flat && "border-b border-border/60",
          )}
        >
          <FileDiffBody file={file} links={links} comments={comments} review={review} wrap={flat} />
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

export function FileDiffBody({
  file,
  links,
  comments,
  review,
  wrap = true,
}: {
  readonly wrap?: boolean
  readonly review: FileReview | undefined
  readonly comments: LineComments | undefined
  readonly file: FileDiff
  readonly links: DiffLinks
}) {
  const [first, ...rest] = file.hunks
  return (
    <>
      {file.binary ? (
        <p className="px-2.5 py-2 text-2sm text-muted-foreground">Binary or too large to show.</p>
      ) : first === undefined ? (
        <p className="px-2.5 py-2 text-2sm text-muted-foreground">
          No line changes (mode change or empty file).
        </p>
      ) : (
        <>
          {file.hunks.length > 1 && review?.onDiscardHunk !== undefined && (
            <HunkBar hunk={first} links={links} review={review} />
          )}
          <HunkLines
            hunk={first}
            {...links}
            comments={comments}
            layout={review?.layout}
            wrap={wrap}
          />
          {rest.map((hunk) => (
            <div key={hunk.index}>
              {review?.onExpandContext !== undefined && (
                <button
                  type="button"
                  onClick={review.onExpandContext}
                  className="flex w-full items-center justify-center gap-1.5 border-t bg-muted/20 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <ChevronsUpDown className="size-3" />
                  Show 20 more lines
                </button>
              )}
              <HunkBar hunk={hunk} links={links} review={review} />
              <HunkLines
                hunk={hunk}
                {...links}
                comments={comments}
                layout={review?.layout}
                wrap={wrap}
              />
            </div>
          ))}
        </>
      )}
    </>
  )
}

function HunkBar({
  hunk,
  links,
  review,
}: {
  readonly hunk: DiffHunk
  readonly review: FileReview | undefined
  readonly links: DiffLinks
}) {
  return (
    <div
      data-diff-anchor="hunk"
      tabIndex={-1}
      className="flex items-center justify-between gap-2 border-y border-border/60 bg-muted/30 pr-1 pl-2.5 py-0.5 outline-none focus-visible:bg-accent/60"
    >
      <code className="font-mono text-xs text-muted-foreground">{hunkHeader(hunk)}</code>
      <div className="flex items-center gap-1">
        <HunkButtons hunk={hunk} {...links} />
        {review?.onDiscardHunk !== undefined && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => review.onDiscardHunk?.(hunk)}
          >
            <Undo2 />
            Discard hunk
          </Button>
        )}
      </div>
    </div>
  )
}

export function PickToggle({
  filePath,
  picked,
  onChange,
  className,
}: {
  readonly filePath: string
  readonly picked: boolean
  readonly onChange: (picked: boolean) => void
  readonly className?: string
}) {
  return (
    <Hint label={picked ? "In the next commit" : "Left out of the next commit"}>
      <Checkbox
        checked={picked}
        className={className}
        onCheckedChange={(next) => onChange(next === true)}
        aria-label={`Commit ${filePath}`}
      />
    </Hint>
  )
}

export function ViewedToggle({
  filePath,
  viewed,
  onChange,
  className,
}: {
  readonly filePath: string
  readonly viewed: boolean
  readonly onChange: (viewed: boolean) => void
  readonly className?: string | undefined
}) {
  return (
    <Hint label={viewed ? "Viewed" : "Mark as viewed"}>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-pressed={viewed}
        aria-label={`Mark ${filePath} as viewed`}
        onClick={() => onChange(!viewed)}
        className={cn(
          "-mr-1 shrink-0 rounded-full [&_svg]:size-4",
          viewed ? "text-success" : "text-muted-foreground hover:text-foreground",
          className,
        )}
      >
        {viewed ? <CircleCheck /> : <Circle />}
      </Button>
    </Hint>
  )
}

const REVEAL =
  "opacity-0 transition-opacity group-focus-within/header:opacity-100 group-hover/header:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none"

const UNFOLD =
  "sr-only group-hover/header:not-sr-only group-has-focus-visible/header:not-sr-only has-data-[state=open]:not-sr-only pointer-coarse:not-sr-only"

export function FileActions({
  file,
  links,
  onDiscard,
  className,
}: {
  readonly file: FileDiff
  readonly links: DiffLinks
  readonly onDiscard?: (() => void) | undefined
  readonly className?: string
}) {
  const editor = useExternalEditor()
  const [first] = file.hunks
  const line = Math.max(1, first?.newStart ?? 1)
  const { onReference, onOpenFile, editorRoot } = links
  const reference =
    onReference === undefined || file.binary
      ? undefined
      : file.hunks.length === 1 && first !== undefined
        ? hunkReference(file.filePath, first)
        : file.filePath
  const editorHref =
    editorRoot === undefined || editor.template === undefined
      ? undefined
      : editorUrl(editor.template, editorRoot, file.filePath, line)
  if (
    reference === undefined &&
    onOpenFile === undefined &&
    editorHref === undefined &&
    onDiscard === undefined
  ) {
    return null
  }
  return (
    <DropdownMenu>
      <Hint label="More">
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Actions for ${file.filePath}`}
            className={cn("shrink-0 text-muted-foreground", REVEAL, className)}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="end" className="w-60">
        {reference !== undefined && onReference !== undefined && (
          <DropdownMenuItem onSelect={() => onReference(reference)}>
            <AtSign />
            Reference in the message
          </DropdownMenuItem>
        )}
        {onOpenFile !== undefined && (
          <DropdownMenuItem onSelect={() => onOpenFile(line)}>
            <FileCode />
            Open in Files
          </DropdownMenuItem>
        )}
        {editorHref !== undefined && (
          <DropdownMenuItem asChild>
            <a href={editorHref}>
              <EditorIcon vscode={editor.vscode} />
              Open in {editor.name}
            </a>
          </DropdownMenuItem>
        )}
        {onDiscard !== undefined && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onDiscard}>
              <Undo2 />
              Discard the changes
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
