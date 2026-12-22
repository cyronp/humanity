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
  Undo2,
} from "lucide-react"
import type { DiffHunk } from "@humanity/contracts"
import { Button } from "@/components/ui/button"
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
import { FILE_STATUS } from "./FileStatus.tsx"
import {
  type DiffLayout,
  EditorIcon,
  HunkButtons,
  HunkLines,
  type LineComments,
} from "./HunkView.tsx"

export interface FileReview {
  readonly layout?: DiffLayout | undefined
  readonly viewed?: boolean | undefined
  readonly onViewedChange?: ((viewed: boolean) => void) | undefined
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

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1)

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1)

export function FileDiffView({
  file,
  onReference,
  editorRoot,
  open: openProp,
  onOpenChange,
  headerActions,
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
  readonly onReference?: ((reference: string) => void) | undefined
  readonly editorRoot?: string | undefined
  readonly open?: boolean | undefined
  readonly onOpenChange?: ((open: boolean) => void) | undefined
}) {
  const [openHere, setOpenHere] = useState(false)
  const open = openProp ?? openHere
  const setOpen = (next: boolean) => {
    setOpenHere(next)
    onOpenChange?.(next)
  }
  const Icon = ICON[file.kind]
  const counts = countChanges(file.hunks)
  const root = file.kind === "delete" ? undefined : editorRoot
  const links = {
    filePath: file.filePath,
    onReference,
    editorRoot: root,
    onOpenFile:
      onOpenFile === undefined || file.kind === "delete"
        ? undefined
        : (line: number) => onOpenFile(file.filePath, line),
  }

  return (
    <Collapsible open={open} onOpenChange={setOpen} asChild>
      <section
        className={cn(
          "group/file overflow-hidden",
          flat ? "border-b" : "rounded-md border bg-card",
        )}
        aria-label={`Changes to ${file.filePath}`}
      >
        <header
          data-diff-anchor="file"
          tabIndex={-1}
          className={cn(
            "group/header flex items-center gap-2 outline-none group-data-[state=open]/file:border-b focus-visible:bg-accent/60",
            flat ? "px-4 py-2 hover:bg-muted/40" : "bg-muted/50 px-3 py-1.5",
          )}
        >
          {review?.onViewedChange !== undefined && (
            <ViewedToggle
              filePath={file.filePath}
              viewed={review.viewed === true}
              onChange={review.onViewedChange}
            />
          )}
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className={cn(
                "flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                flat ? "-my-2 py-2" : "-my-1.5 py-1.5",
                review?.onViewedChange === undefined && (flat ? "-ml-4 pl-4" : "-ml-3 pl-3"),
                review?.viewed === true && "opacity-60",
              )}
              aria-label={`${open ? "Hide" : "Show"} the changes to ${file.filePath}`}
            >
              <Icon
                aria-label={FILE_STATUS[file.kind].label}
                className={`size-4 shrink-0 ${FILE_STATUS[file.kind].color}`}
              />
              <code
                className={cn(
                  "flex min-w-0 font-mono text-xs font-medium",
                  file.kind === "delete" && "line-through",
                )}
                title={file.filePath}
              >
                <span className="truncate text-muted-foreground">{folderOf(file.filePath)}</span>
                <span className="shrink-0">{nameOf(file.filePath)}</span>
              </code>
              {file.previousPath !== undefined && (
                <span className="min-w-0 truncate text-xs text-muted-foreground">
                  from <code>{file.previousPath}</code>
                </span>
              )}
              <ChangeCount {...counts} />
            </button>
          </CollapsibleTrigger>
          {headerActions !== undefined && (
            <div className="flex shrink-0 items-center gap-1">{headerActions}</div>
          )}
          <FileActions file={file} links={links} onDiscard={review?.onDiscardFile} />
        </header>
        <CollapsibleContent>
          <FileDiffBody file={file} links={links} comments={comments} review={review} />
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

function FileDiffBody({
  file,
  links,
  comments,
  review,
}: {
  readonly review: FileReview | undefined
  readonly comments: LineComments | undefined
  readonly file: FileDiff
  readonly links: {
    readonly filePath: string
    readonly onReference?: ((reference: string) => void) | undefined
    readonly editorRoot?: string | undefined
    readonly onOpenFile?: ((line: number) => void) | undefined
  }
}) {
  const [first, ...rest] = file.hunks
  return (
    <>
      {file.binary ? (
        <p className="p-3 text-xs text-muted-foreground">Binary or too large to show.</p>
      ) : first === undefined ? (
        <p className="p-3 text-xs text-muted-foreground">
          No line changes (mode change or empty file).
        </p>
      ) : (
        <>
          {file.hunks.length > 1 && review?.onDiscardHunk !== undefined && (
            <HunkBar hunk={first} links={links} review={review} />
          )}
          <HunkLines hunk={first} {...links} comments={comments} layout={review?.layout} />
          {rest.map((hunk) => (
            <div key={hunk.index}>
              {review?.onExpandContext !== undefined && (
                <button
                  type="button"
                  onClick={review.onExpandContext}
                  className="flex w-full items-center justify-center gap-1.5 border-t bg-muted/20 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                  title="Show 20 more lines around every change"
                >
                  <ChevronsUpDown className="size-3" />
                  Expand context (+20 lines)
                </button>
              )}
              <HunkBar hunk={hunk} links={links} review={review} />
              <HunkLines hunk={hunk} {...links} comments={comments} layout={review?.layout} />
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
  readonly links: {
    readonly filePath: string
    readonly onReference?: ((reference: string) => void) | undefined
    readonly editorRoot?: string | undefined
    readonly onOpenFile?: ((line: number) => void) | undefined
  }
}) {
  return (
    <div
      data-diff-anchor="hunk"
      tabIndex={-1}
      className="flex items-center justify-between gap-2 border-y bg-muted/30 px-3 py-0.5 outline-none focus-visible:bg-accent/60"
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
            title="Put this hunk back as it was in the last commit"
          >
            <Undo2 />
            Discard hunk
          </Button>
        )}
      </div>
    </div>
  )
}

function ViewedToggle({
  filePath,
  viewed,
  onChange,
}: {
  readonly filePath: string
  readonly viewed: boolean
  readonly onChange: (viewed: boolean) => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-pressed={viewed}
      aria-label={`Mark ${filePath} as viewed`}
      title={viewed ? "Viewed" : "Mark as viewed"}
      onClick={() => onChange(!viewed)}
      className={cn(
        "-ml-1 shrink-0 rounded-full [&_svg]:size-4",
        viewed ? "text-background" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {viewed ? <CircleCheck className="fill-foreground" /> : <Circle />}
    </Button>
  )
}

const REVEAL =
  "opacity-0 transition-opacity group-focus-within/header:opacity-100 group-hover/header:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none"

function FileActions({
  file,
  links,
  onDiscard,
}: {
  readonly file: FileDiff
  readonly links: {
    readonly filePath: string
    readonly onReference?: ((reference: string) => void) | undefined
    readonly editorRoot?: string | undefined
    readonly onOpenFile?: ((line: number) => void) | undefined
  }
  readonly onDiscard?: (() => void) | undefined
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
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Actions for ${file.filePath}`}
          className={cn("shrink-0 text-muted-foreground", REVEAL)}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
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
