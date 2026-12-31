import { type FileDiff, filePreviewKind, type Session } from "@humanity/contracts"
import { computeHunks } from "@humanity/diff"
import { EditorView } from "@codemirror/view"
import { cn } from "cn"
import {
  AlertTriangle,
  Braces,
  ChevronLeft,
  Circle,
  Copy,
  Ellipsis,
  Eye,
  FileQuestion,
  GitCommitHorizontal,
  Hash,
  Loader2,
  PanelLeft,
  X,
} from "lucide-react"
import {
  type CSSProperties,
  type KeyboardEvent,
  lazy,
  type ReactNode,
  Suspense,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { Hint } from "@/components/Hint"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useAfterClose } from "@/lib/afterClose"
import { copyToClipboard } from "@/lib/clipboard"
import { type SyntaxColors, useSyntaxColors } from "@/lib/highlighter"
import { PaneFooter, PaneHeader, PaneWell } from "@/features/session/panel/Pane"
import { FileDiffView } from "@/features/diff/FileDiffView"
import { isMac, matchesShortcut, modShortcut, shortcutLabel } from "@/lib/shortcuts"
import { EditorJump, type JumpMode } from "./EditorJump.tsx"
import { absolutePathOf } from "./entries.ts"
import { FileIcon } from "./FileIcon.tsx"
import { nameOf } from "./tree.ts"
import type { DocSnapshot, FileWorkspace, WorkspaceSnapshot } from "./workspace.ts"
import "./editor.css"
import { Reorder } from "@/components/motion/Reorder"
import { useActiveInView } from "@/lib/useActiveInView"

const FilePreview = lazy(() => import("./FilePreview.tsx"))

const syntaxStyle = (colors: SyntaxColors | undefined): CSSProperties | undefined =>
  colors === undefined
    ? undefined
    : (Object.fromEntries(
        Object.entries(colors).map(([role, color]) => [`--syntax-${role}`, color]),
      ) as CSSProperties)

export type PreviewMode = "edit" | "split" | "preview"

const useLiveText = (workspace: FileWorkspace, path: string | null, live: boolean) =>
  useSyncExternalStore(
    (listener) => {
      if (!live) return () => {}
      const text = workspace.onText((changed) => {
        if (changed === path) listener()
      })
      const any = workspace.subscribe(listener)
      return () => {
        text()
        any()
      }
    },
    () => (live && path !== null ? (workspace.contentOf(path) ?? "") : ""),
  )

const sizeLabel = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

export function EditorPane({
  session,
  workspace,
  snapshot,
  readOnly,
  icons,
  previewModes,
  onPreviewModesChange,
  onBack,
  onShowList,
  onReference,
}: {
  readonly session: Session
  readonly previewModes: ReadonlyMap<string, PreviewMode>
  readonly onPreviewModesChange: (modes: ReadonlyMap<string, PreviewMode>) => void
  readonly onBack: (() => void) | undefined
  readonly onShowList: (() => void) | undefined
  readonly icons: boolean
  readonly workspace: FileWorkspace
  readonly snapshot: WorkspaceSnapshot
  readonly readOnly: boolean
  readonly onReference?: ((reference: string) => void) | undefined
}) {
  const host = useRef<HTMLDivElement>(null)
  const syntax = useSyntaxColors()
  const [closing, setClosing] = useState<string>()
  const [comparing, setComparing] = useState<{ path: string; diff: FileDiff }>()
  const [jump, setJump] = useState<JumpMode>()
  const [switching, setSwitching] = useState<{
    readonly order: ReadonlyArray<string>
    readonly index: number
  }>()
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; path: string }>()
  const active = snapshot.tabs.active
  const doc = active === null ? undefined : snapshot.docs.get(active)
  const previewKind = active === null ? undefined : filePreviewKind(active)
  const mode: PreviewMode =
    doc?.view.kind === "text" && previewKind !== undefined && active !== null
      ? (previewModes.get(active) ?? "edit")
      : "edit"
  const liveText = useDeferredValue(useLiveText(workspace, active, mode !== "edit"))
  const preview =
    mode !== "edit" && previewKind !== undefined ? { kind: previewKind, text: liveText } : undefined
  const textShown = doc?.view.kind === "text" && mode !== "preview"
  const split = mode === "split"

  const setPreviewMode = (path: string, next: PreviewMode) => {
    const modes = new Map(previewModes)
    if (next === "edit") modes.delete(path)
    else modes.set(path, next)
    onPreviewModesChange(modes)
  }

  const closeMany = (paths: ReadonlyArray<string>) => {
    const kept = workspace.closeMany(paths)
    if (kept.length === 1 && kept[0] !== undefined) {
      workspace.activate(kept[0])
      setClosing(kept[0])
    }
  }

  const onKeyDownCapture = (event: KeyboardEvent) => {
    const mac = isMac()
    if (matchesShortcut("editor.line", event, mac)) {
      if (!textShown) return
      event.preventDefault()
      event.stopPropagation()
      setJump("line")
      return
    }
    if (matchesShortcut("editor.symbol", event, mac)) {
      if (doc?.view.kind !== "text") return
      event.preventDefault()
      event.stopPropagation()
      setJump("symbol")
      return
    }
    if (matchesShortcut("editor.close", event, mac)) {
      if (active === null) return
      event.preventDefault()
      event.stopPropagation()
      requestClose(active)
      return
    }
    if (event.ctrlKey && !event.metaKey && !event.altKey && event.key === "Tab") {
      event.preventDefault()
      event.stopPropagation()
      const order = switching?.order ?? workspace.recentTabs()
      if (order.length < 2) return
      const step = event.shiftKey ? -1 : 1
      const from = switching?.index ?? 0
      setSwitching({ order, index: (from + step + order.length) % order.length })
    }
  }

  useEffect(() => {
    if (switching === undefined) return
    const onKeyUp = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Control") return
      const path = switching.order[switching.index]
      setSwitching(undefined)
      if (path !== undefined) workspace.open(path, { focus: true })
    }
    const onBlur = () => setSwitching(undefined)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", onBlur)
    return () => {
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", onBlur)
    }
  }, [switching, workspace])

  useEffect(() => {
    const parent = host.current
    if (parent === null) return
    const view = new EditorView({ parent })
    workspace.attach(view)
    return () => {
      workspace.attach(null)
      view.destroy()
    }
  }, [workspace])

  useEffect(() => {
    workspace.show(textShown ? active : null)
  }, [workspace, active, textShown])

  const requestClose = (path: string) => {
    if (workspace.isDirty(path)) setClosing(path)
    else workspace.close(path)
  }

  const tabStrip = useRef<HTMLDivElement>(null)
  useActiveInView(tabStrip, active, snapshot.tabs.open.length)

  const compare = async (path: string) => {
    const disk = await workspace.readDisk(path)
    const mine = workspace.contentOf(path)
    if (disk === null || mine === undefined) return
    const hunks = computeHunks(disk, mine).map(({ id: _, status: __, ...hunk }) => hunk)
    setComparing({ path, diff: { filePath: path, kind: "modify", binary: false, hunks } })
  }

  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col",
        onBack === undefined && onShowList === undefined && "[--pane-start:0px]",
      )}
      onKeyDownCapture={onKeyDownCapture}
    >
      <FileHeader
        path={active}
        previewMode={doc?.view.kind === "text" && previewKind !== undefined ? mode : undefined}
        onPreviewMode={(next) => active !== null && setPreviewMode(active, next)}
        editable={textShown}
        symbols={doc?.view.kind === "text"}
        onJump={setJump}
        blame={snapshot.blame}
        onToggleBlame={() => workspace.toggleBlame()}
        onCopyPath={(absolute) =>
          active !== null &&
          void copyToClipboard(absolute ? absolutePathOf(session.worktreePath, active) : active)
        }
        onClose={() => active !== null && requestClose(active)}
        onBack={onBack}
        onShowList={onShowList}
      />
      {snapshot.tabs.open.length > 1 && (
        <div
          ref={tabStrip}
          role="tablist"
          aria-label="Open files"
          className="relative flex h-8 shrink-0 scroll-fade-x items-center gap-0.5 overflow-x-auto px-1 pb-1 scrollbar-none"
        >
          <Reorder order={snapshot.tabs.open.join("\n")} list={tabStrip}>
            {snapshot.tabs.open.map((path) => (
              <EditorTab
                key={path}
                path={path}
                doc={snapshot.docs.get(path)}
                active={path === active}
                icons={icons}
                onSelect={() => workspace.activate(path)}
                onClose={() => requestClose(path)}
                onMenu={(x, y) => setTabMenu({ x, y, path })}
              />
            ))}
          </Reorder>
        </div>
      )}
      <PaneWell>
        {doc?.conflict !== undefined && (
          <ConflictBar
            doc={doc}
            onCompare={() => void compare(doc.path)}
            onKeepMine={() => void workspace.keepMine(doc.path)}
            onTakeDisk={() => void workspace.takeDisk(doc.path)}
            onClose={() => workspace.close(doc.path)}
          />
        )}
        {doc?.saveError !== undefined && (
          <p
            role="alert"
            className="shrink-0 border-b bg-destructive/10 px-3 py-1.5 text-2sm text-destructive"
          >
            {doc.saveError}
          </p>
        )}
        <div className="relative min-h-0 flex-1">
          <div
            ref={host}
            style={syntaxStyle(syntax)}
            className={cn(
              "files-editor absolute inset-y-0 left-0",
              split ? "right-1/2 border-r" : "right-0",
              !textShown && "invisible",
            )}
          />
          <div
            className={cn(
              "pointer-events-none absolute inset-y-0 left-0 z-20",
              split ? "right-1/2" : "right-0",
            )}
          >
            {jump !== undefined && active !== null && (
              <EditorJump
                mode={jump}
                sessionId={session.id}
                path={active}
                content={workspace.contentOf(active) ?? ""}
                onJump={(path, line, column) => {
                  setJump(undefined)
                  workspace.reveal(path, line, column, 0)
                }}
                onClose={() => {
                  setJump(undefined)
                  workspace.open(active, { focus: true })
                }}
              />
            )}
            {switching !== undefined && (
              <TabSwitcher
                order={switching.order}
                index={switching.index}
                docs={snapshot.docs}
                icons={icons}
              />
            )}
          </div>
          {preview !== undefined ? (
            <ScrollArea
              orientation="both"
              className={cn("absolute inset-y-0 right-0", split ? "left-1/2" : "left-0")}
              viewportClassName="[&>div]:flex! [&>div]:min-h-full [&>div]:flex-col"
            >
              <Suspense
                fallback={<Loader2 className="m-6 size-5 animate-spin text-muted-foreground" />}
              >
                <FilePreview kind={preview.kind} text={preview.text} session={session} />
              </Suspense>
            </ScrollArea>
          ) : doc?.view.kind === "image" ? (
            <div className="absolute inset-0 flex items-center justify-center overflow-hidden bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px] p-6">
              <img
                src={doc.view.src}
                alt={doc.path}
                className="max-h-full max-w-full object-contain shadow-sm"
              />
            </div>
          ) : (
            !textShown && (
              <div className="absolute inset-0 flex items-center justify-center p-6">
                <Placeholder doc={doc} />
              </div>
            )
          )}
        </div>
      </PaneWell>
      {doc !== undefined && (
        <FileFooter
          key={doc.path}
          doc={doc}
          workspace={workspace}
          readOnly={readOnly}
          onSave={() => void workspace.save(doc.path)}
          onReference={onReference === undefined ? undefined : () => onReference(doc.path)}
        />
      )}
      {tabMenu !== undefined && (
        <DropdownMenu open onOpenChange={(next) => !next && setTabMenu(undefined)}>
          <DropdownMenuTrigger asChild>
            <span
              aria-hidden="true"
              className="fixed size-0"
              style={{ left: tabMenu.x, top: tabMenu.y }}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-52">
            <DropdownMenuItem onSelect={() => requestClose(tabMenu.path)}>
              Close
              <span className="ml-auto text-xs text-muted-foreground">
                {shortcutLabel("editor.close")}
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={snapshot.tabs.open.length < 2}
              onSelect={() => closeMany(snapshot.tabs.open.filter((path) => path !== tabMenu.path))}
            >
              Close others
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => closeMany(snapshot.tabs.open)}>
              Close all
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                closeMany(snapshot.tabs.open.filter((path) => !workspace.isDirty(path)))
              }
            >
              Close saved
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() =>
                void copyToClipboard(absolutePathOf(session.worktreePath, tabMenu.path))
              }
            >
              <Copy />
              Copy path
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void copyToClipboard(tabMenu.path)}>
              <Copy />
              Copy relative path
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <AlertDialog
        open={closing !== undefined}
        onOpenChange={(open) => !open && setClosing(undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{`Save the changes to ${closing === undefined ? "" : nameOf(closing)}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              Your changes are lost if you don't save them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="muted"
              onClick={() => {
                if (closing !== undefined) workspace.close(closing)
                setClosing(undefined)
              }}
            >
              Don't save
            </Button>
            <AlertDialogAction
              disabled={readOnly}
              onClick={() => {
                const path = closing
                setClosing(undefined)
                if (path === undefined) return
                void workspace.save(path).then(() => {
                  if (!workspace.isDirty(path)) workspace.close(path)
                })
              }}
            >
              Save
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog
        open={comparing !== undefined}
        onOpenChange={(open) => !open && setComparing(undefined)}
      >
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>
              {comparing === undefined ? "" : `${comparing.path}: on disk ↔ yours`}
            </DialogTitle>
            <DialogDescription>
              Removed lines are on disk now; added lines are your unsaved version.
            </DialogDescription>
          </DialogHeader>
          {comparing !== undefined && (
            <ScrollArea className="well min-h-0 flex-1 overflow-hidden smooth-16">
              {comparing.diff.hunks.length === 0 ? (
                <p className="px-3.5 py-3 text-2sm text-muted-foreground">
                  Both versions are the same.
                </p>
              ) : (
                <FileDiffView file={comparing.diff} flat open />
              )}
            </ScrollArea>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function EditorTab({
  path,
  doc,
  active,
  icons,
  onSelect,
  onClose,
  onMenu,
}: {
  readonly icons: boolean
  readonly path: string
  readonly doc: DocSnapshot | undefined
  readonly active: boolean
  readonly onSelect: () => void
  readonly onClose: () => void
  readonly onMenu: (x: number, y: number) => void
}) {
  const dirty = doc?.view.kind === "text" && doc.view.dirty
  return (
    <div
      data-motion-key={path}
      className={cn(
        "group/tab flex h-7 shrink-0 items-center gap-1.5 rounded-[10px] pr-0.5 pl-2 text-xs",
        active ? "bg-selected text-foreground" : "text-muted-foreground hover:bg-foreground/8",
      )}
      onAuxClick={(event) => {
        if (event.button === 1) onClose()
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        onMenu(event.clientX, event.clientY)
      }}
    >
      {icons && <FileIcon path={path} />}
      <Hint label={path}>
        <button
          type="button"
          role="tab"
          aria-selected={active}
          onClick={onSelect}
          className={cn(
            "max-w-48 truncate py-1 outline-none focus-visible:underline",
            doc?.conflict !== undefined && "text-warning",
          )}
        >
          {nameOf(path)}
        </button>
      </Hint>
      <Hint label={dirty ? "Unsaved changes" : "Close"}>
        <button
          type="button"
          onClick={onClose}
          aria-label={dirty ? `Close ${path} (unsaved)` : `Close ${path}`}
          className="group/close flex size-6 items-center justify-center rounded-lg hover:bg-foreground/10"
        >
          {dirty ? (
            <>
              <Circle className="size-2 fill-current group-hover/close:hidden" />
              <X className="hidden size-3.5 group-hover/close:block" />
            </>
          ) : (
            <X className={cn("size-3.5", !active && "opacity-0 group-hover/tab:opacity-100")} />
          )}
        </button>
      </Hint>
    </div>
  )
}

function FileHeader({
  path,
  previewMode,
  onPreviewMode,
  editable,
  symbols,
  onJump,
  blame,
  onToggleBlame,
  onCopyPath,
  onClose,
  onBack,
  onShowList,
}: {
  readonly path: string | null
  readonly previewMode: PreviewMode | undefined
  readonly onPreviewMode: (mode: PreviewMode) => void
  readonly editable: boolean
  readonly symbols: boolean
  readonly onJump: (mode: JumpMode) => void
  readonly blame: boolean
  readonly onToggleBlame: () => void
  readonly onCopyPath: (absolute: boolean) => void
  readonly onClose: () => void
  readonly onBack: (() => void) | undefined
  readonly onShowList: (() => void) | undefined
}) {
  const name = path === null ? "" : nameOf(path)
  const folder = path === null ? "" : path.slice(0, path.length - name.length)
  const { after, onCloseAutoFocus } = useAfterClose()
  const jump = (mode: JumpMode) => after(() => onJump(mode))
  return (
    <PaneHeader className={cn((onBack !== undefined || onShowList !== undefined) && "pl-1")}>
      {onBack !== undefined && (
        <IconButton
          variant="ghost"
          size="icon-sm"
          label="Back to the files"
          className="text-muted-foreground"
          onClick={onBack}
        >
          <ChevronLeft />
        </IconButton>
      )}
      {onShowList !== undefined && (
        <IconButton
          variant="ghost"
          size="icon-sm"
          label="Show the list"
          className="text-muted-foreground"
          onClick={onShowList}
        >
          <PanelLeft />
        </IconButton>
      )}
      <code className="flex min-w-0 flex-1 font-mono text-xs" title={path ?? undefined}>
        <span className="truncate text-muted-foreground">{folder}</span>
        <span className="max-w-full shrink-0 truncate">{name}</span>
      </code>
      {previewMode !== undefined && (
        <IconButton
          variant="ghost"
          size="icon-sm"
          label="Preview"
          aria-pressed={previewMode !== "edit"}
          tooltip={previewMode === "edit" ? "Show it rendered" : "Show the source"}
          className={cn("text-muted-foreground", previewMode !== "edit" && "bg-selected")}
          onClick={() => onPreviewMode(previewMode === "edit" ? "preview" : "edit")}
        >
          <Eye />
        </IconButton>
      )}
      {path !== null && (
        <DropdownMenu>
          <Hint label="More">
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="More for this file"
                className="text-muted-foreground"
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end" className="w-64" onCloseAutoFocus={onCloseAutoFocus}>
            {previewMode !== undefined && (
              <>
                <DropdownMenuRadioGroup
                  aria-label="Show the source, both, or the rendered file"
                  value={previewMode}
                  onValueChange={(next) => {
                    if (next === "edit" || next === "split" || next === "preview")
                      onPreviewMode(next)
                  }}
                >
                  <DropdownMenuRadioItem value="edit">Source</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="split">Source and preview</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="preview">Preview</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
              </>
            )}
            {symbols && (
              <>
                <DropdownMenuItem disabled={!editable} onSelect={() => jump("line")}>
                  <Hash />
                  Go to a line
                  <DropdownMenuShortcut>{shortcutLabel("editor.line")}</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => jump("symbol")}>
                  <Braces />
                  Go to a symbol
                  <DropdownMenuShortcut>{shortcutLabel("editor.symbol")}</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuCheckboxItem
                  disabled={!editable}
                  checked={blame}
                  onCheckedChange={onToggleBlame}
                >
                  <GitCommitHorizontal />
                  Who changed each line
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onSelect={() => onCopyPath(true)}>
              <Copy />
              Copy path
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onCopyPath(false)}>
              <Copy />
              Copy relative path
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onClose}>
              <X />
              Close the file
              <DropdownMenuShortcut>{shortcutLabel("editor.close")}</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </PaneHeader>
  )
}

function FileFooter({
  doc,
  workspace,
  readOnly,
  onSave,
  onReference,
}: {
  readonly doc: DocSnapshot
  readonly workspace: FileWorkspace
  readonly readOnly: boolean
  readonly onSave: () => void
  readonly onReference: (() => void) | undefined
}) {
  const picked = useSyncExternalStore(workspace.onPick, () => workspace.pickLabel(doc.path))
  const [added, setAdded] = useState<string>()
  const text = doc.view.kind === "text" ? doc.view : undefined
  const unsaved = text !== undefined && text.dirty && !readOnly
  const note = text?.saving
    ? "Saving…"
    : unsaved
      ? "Not saved yet"
      : added !== undefined && added === picked
        ? "Added to your message"
        : [picked, doc.view.kind === "image" && sizeLabel(doc.view.size), readOnly && "Read-only"]
            .filter(Boolean)
            .join(" · ")
  if (doc.view.kind === "missing" || (onReference === undefined && note === "")) return null
  return (
    <PaneFooter>
      <span role="status" className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
        {note}
      </span>
      {onReference !== undefined && (
        <Button
          size="sm"
          variant={unsaved ? "ghost" : "default"}
          onClick={() => {
            onReference()
            setAdded(picked)
          }}
        >
          Add to my message
        </Button>
      )}
      {unsaved && (
        <Hint label="Save (Ctrl+S)">
          <Button size="sm" disabled={text.saving} onClick={onSave}>
            Save
          </Button>
        </Hint>
      )}
    </PaneFooter>
  )
}

function TabSwitcher({
  order,
  index,
  docs,
  icons,
}: {
  readonly order: ReadonlyArray<string>
  readonly index: number
  readonly docs: ReadonlyMap<string, DocSnapshot>
  readonly icons: boolean
}) {
  return (
    <div
      role="listbox"
      aria-label="Recently used files"
      className="pointer-events-auto absolute inset-x-0 top-2 z-20 mx-auto w-[min(26rem,calc(100%-2rem))] overflow-hidden border bg-popover p-1 smooth-16 text-popover-foreground shadow-lg"
    >
      {order.map((path, at) => {
        const view = docs.get(path)?.view
        return (
          <div
            key={path}
            role="option"
            aria-selected={at === index}
            className={cn(
              "flex items-center gap-2 px-2.5 py-1.5 text-2sm smooth-12",
              at === index && "bg-selected text-foreground",
            )}
          >
            {icons && <FileIcon path={path} />}
            <span className="truncate font-medium">{nameOf(path)}</span>
            {view?.kind === "text" && view.dirty && (
              <Circle className="size-2 shrink-0 fill-current" aria-label="Unsaved" />
            )}
            <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">{path}</span>
          </div>
        )
      })}
    </div>
  )
}

function ConflictBar({
  doc,
  onCompare,
  onKeepMine,
  onTakeDisk,
  onClose,
}: {
  readonly doc: DocSnapshot
  readonly onCompare: () => void
  readonly onKeepMine: () => void
  readonly onTakeDisk: () => void
  readonly onClose: () => void
}) {
  const deleted = doc.conflict?.version === null
  const dirty = doc.view.kind === "text" && doc.view.dirty
  return (
    <div
      role="alert"
      className="flex shrink-0 flex-col gap-2 border-b bg-warning/15 px-3 py-2 text-xs"
    >
      <p className="flex items-start gap-2">
        <AlertTriangle className="size-4 shrink-0 text-warning" />
        <span className="min-w-0 flex-1">
          {deleted
            ? "Deleted on disk."
            : dirty
              ? "Changed on disk while you had unsaved changes."
              : "Changed on disk since you last saved."}
        </span>
      </p>
      <div className="flex flex-wrap items-center justify-end gap-1 [&>button]:rounded-full">
        {!deleted && dirty && (
          <Button variant="ghost" size="xs" onClick={onCompare}>
            Compare
          </Button>
        )}
        {deleted ? (
          <Button variant="ghost" size="xs" onClick={onClose}>
            Close
          </Button>
        ) : (
          <Button variant="outline" size="xs" onClick={onTakeDisk}>
            Use the file on disk
          </Button>
        )}
        <Button size="xs" onClick={onKeepMine}>
          {deleted ? "Save mine again" : "Keep mine"}
        </Button>
      </div>
    </div>
  )
}

function Placeholder({ doc }: { readonly doc: DocSnapshot | undefined }) {
  const message: ReactNode =
    doc === undefined ? (
      <>
        <FileQuestion className="size-8 text-muted-foreground/60" />
        <span>Pick a file in the tree, or press {modShortcut("P")} to find one.</span>
      </>
    ) : doc.view.kind === "loading" ? (
      <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading" />
    ) : doc.view.kind === "binary" ? (
      `${nameOf(doc.path)} is a binary file (${sizeLabel(doc.view.size)}), which the editor does not show.`
    ) : doc.view.kind === "tooLarge" ? (
      `${nameOf(doc.path)} is ${sizeLabel(doc.view.size)}, too large to open here.`
    ) : doc.view.kind === "missing" ? (
      `${doc.path} no longer exists.`
    ) : doc.view.kind === "error" ? (
      doc.view.message
    ) : null
  return (
    <div className="flex max-w-sm flex-col items-center gap-3 text-center text-2sm text-muted-foreground">
      {message}
    </div>
  )
}
