import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { DEFAULT_EDITOR_PREFERENCES, type Session } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import {
  Ellipsis,
  FilePlus,
  FolderOpen,
  FolderPlus,
  FoldVertical,
  PanelLeft,
  Plus,
  RefreshCw,
  Replace,
  X,
} from "lucide-react"
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { Hint } from "@/components/Hint"
import { AsyncView } from "@/components/AsyncView"
import { ResizeHandle } from "@/components/ResizeHandle"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { PaneHeader, PaneWell } from "@/features/session/panel/Pane"
import { useStoredFlag } from "@/features/terminal/dock"
import { useStoredWidth } from "@/lib/resize"
import { openWorkFolderAtom } from "@/features/system/atoms"
import { useAfterClose } from "@/lib/afterClose"
import { copyToClipboard } from "@/lib/clipboard"
import { editorUrl } from "@/lib/editor"
import { modShortcut, shortcutLabel } from "@/lib/shortcuts"
import {
  editorPreferencesAtom,
  refreshFilesAtom,
  fileListAtom,
  fileChangesAtom,
  fileVersionsAtom,
  readFileAtom,
  writeFileAtom,
  fileGitStateAtom,
} from "./atoms.ts"
import { ChangedFiles, FileRow, SectionLabel } from "./ChangedFiles.tsx"
import { EditorPane, type PreviewMode } from "./EditorPane.tsx"
import { EntryDialog, type EntryResult } from "./EntryDialog.tsx"
import { absolutePathOf, type EntryAction, isUnder, movedPath } from "./entries.ts"
import { FileSearch } from "./FileSearch.tsx"
import { FileTree, type TreeMenu } from "./FileTree.tsx"
import { onOpenFileRequest, takeFilesAction, takeOpenFileRequest } from "./openRequest.ts"
import { useExternalEditor } from "./useExternalEditor.ts"
import { ancestorsOf, treeChanges } from "./tree.ts"
import { useFileNames } from "./useFileNames.ts"
import { anyUnsaved, workspaceFor } from "./workspace.ts"

const POLL_MS = 2000
const NO_FILES: ReadonlyArray<string> = []
const lastListings = new Map<string, ReadonlyArray<string>>()
const TREE_MIN_WIDTH = 200
const TREE_DEFAULT_WIDTH = 280
const EDITOR_MIN_WIDTH = 320
const SIDE_BY_SIDE_WIDTH = 680
const NAMES_SHOWN = 6

let guarding = false

const guardUnsaved = () => {
  if (guarding) return
  guarding = true
  window.addEventListener("beforeunload", (event) => {
    if (anyUnsaved()) event.preventDefault()
  })
}

export default function FilesPanel({
  session,
  activity,
  onReference,
}: {
  readonly session: Session
  readonly activity: number
  readonly onReference?: ((reference: string) => void) | undefined
}) {
  const workspace = workspaceFor(session.id)
  const snapshot = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot)
  const readOnly = session.status === "ended"

  const read = useAtomSet(readFileAtom, { mode: "promiseExit" })
  const versions = useAtomSet(fileVersionsAtom, { mode: "promiseExit" })
  const write = useAtomSet(writeFileAtom, { mode: "promiseExit" })
  const gitState = useAtomSet(fileGitStateAtom, { mode: "promiseExit" })
  const listing = useAtomValue(fileListAtom(session.id))
  const diff = useAtomValue(fileChangesAtom(session.id))
  const refreshFiles = useAtomSet(refreshFilesAtom)
  const refreshListing = useAtomRefresh(fileListAtom(session.id))
  const refreshDiff = useAtomRefresh(fileChangesAtom(session.id))
  const storedPreferences = useAtomValue(editorPreferencesAtom)
  const preferences = AsyncResult.isSuccess(storedPreferences)
    ? storedPreferences.value
    : DEFAULT_EDITOR_PREFERENCES

  workspace.connect(
    {
      read: (path) => read({ payload: { sessionId: session.id, path } }),
      versions: (paths) => versions({ payload: { sessionId: session.id, paths: [...paths] } }),
      write: (request) => write({ payload: { sessionId: session.id, ...request } }),
      gitState: (path, blame) => gitState({ payload: { sessionId: session.id, path, blame } }),
    },
    readOnly,
    preferences,
  )

  useEffect(guardUnsaved, [])

  useEffect(() => {
    refreshListing()
    refreshDiff()
    void workspace.poll()
    workspace.refreshShownGit()
  }, [activity, session.branch, session.worktreePath, refreshListing, refreshDiff, workspace])

  useEffect(() => {
    if (snapshot.revision === 0) return
    refreshFiles(session.id)
  }, [snapshot.revision, session.id, refreshFiles])

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void workspace.poll()
    }
    const timer = window.setInterval(tick, POLL_MS)
    window.addEventListener("focus", refreshDiff)
    window.addEventListener("focus", tick)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", refreshDiff)
      window.removeEventListener("focus", tick)
    }
  }, [workspace, refreshDiff])

  const [treeShown, setTreeShown] = useStoredFlag("humanity.files-tree", true)
  const [listAsked, setListAsked] = useState(false)
  const [asked, setAsked] = useState(0)
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState(0)
  const [fieldFocused, setFieldFocused] = useState(false)
  const [allNames, setAllNames] = useState(false)
  const [previewModes, setPreviewModes] = useState<ReadonlyMap<string, PreviewMode>>(new Map())
  const field = useRef<HTMLInputElement>(null)
  const namesId = useId()
  const find = useCallback(() => {
    setListAsked(true)
    setTreeShown(true)
    setAsked((current) => current + 1)
  }, [setTreeShown])
  useEffect(() => {
    if (asked === 0) return
    field.current?.focus()
    field.current?.select()
  }, [asked])
  const { after, onCloseAutoFocus } = useAfterClose()
  const [entryAction, setEntryAction] = useState<EntryAction>()
  const [replacing, setReplacing] = useState(false)
  const [madeFolders, setMadeFolders] = useState<ReadonlyArray<string>>([])
  const externalEditor = useExternalEditor()
  const openWorkFolder = useAtomSet(openWorkFolderAtom, { mode: "promiseExit" })

  const editing = snapshot.tabs.open.length > 0
  const body = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  useLayoutEffect(() => {
    const element = body.current
    if (element === null) return
    const measure = () => setWide(element.offsetWidth >= SIDE_BY_SIDE_WIDTH)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const beside = wide && editing
  const listVisible = !editing || (wide ? treeShown : listAsked)
  const editorVisible = editing && (wide || !listAsked)
  const [treeWidth, setTreeWidth] = useStoredWidth("humanity.files-tree-width")
  const treeColumn = useRef<HTMLDivElement>(null)

  const changes = useMemo(() => treeChanges(AsyncResult.isSuccess(diff) ? diff.value : []), [diff])

  const open = (path: string) => {
    setListAsked(false)
    workspace.expand(ancestorsOf(path))
    workspace.open(path, { focus: true })
  }

  const recent = snapshot.tabs.open
  const found = useFileNames(session.id, query, recent)
  const searching = query !== "" || replacing
  const openNow = !searching && recent.length > 1 && !wide ? recent : NO_FILES
  const names = replacing ? NO_FILES : query === "" ? openNow : found
  const shownNames = query === "" || allNames ? names : names.slice(0, NAMES_SHOWN)
  const pickedName = shownNames[Math.min(picked, shownNames.length - 1)]

  const ask = (next: string) => {
    setQuery(next)
    setPicked(0)
    setAllNames(false)
  }

  const leaveSearch = () => {
    ask("")
    setReplacing(false)
  }

  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (shownNames.length === 0) return
      event.preventDefault()
      const step = event.key === "ArrowDown" ? 1 : -1
      const from = Math.min(picked, shownNames.length - 1)
      setPicked((from + step + shownNames.length) % shownNames.length)
    }
    if (event.key === "Enter") {
      event.preventDefault()
      if (pickedName !== undefined) open(pickedName)
      else if (!searching && snapshot.tabs.active !== null) open(snapshot.tabs.active)
      else if (!replacing)
        treeColumn.current?.querySelector<HTMLButtonElement>("[data-match]")?.click()
    }
    if (event.key === "Escape") {
      if (!searching && (!editing || snapshot.tabs.active === null)) return
      event.preventDefault()
      event.stopPropagation()
      if (searching) leaveSearch()
      else open(snapshot.tabs.active ?? "")
    }
  }

  useEffect(() => {
    const take = () => {
      const action = takeFilesAction(session.id)
      if (action === "quickOpen") find()
      if (action === "search" || action === "replace") {
        find()
        setReplacing(action === "replace")
      }
      const request = takeOpenFileRequest(session.id)
      if (request === undefined) return
      setListAsked(false)
      workspace.expand(ancestorsOf(request.path))
      if (request.line === null) workspace.open(request.path, { focus: true })
      else workspace.reveal(request.path, request.line, request.column ?? 1, 0)
    }
    take()
    return onOpenFileRequest(session.id, take)
  }, [find, session.id, workspace])

  const fetched = AsyncResult.isSuccess(listing) ? listing.value.files : undefined
  useEffect(() => {
    if (fetched !== undefined) lastListings.set(session.worktreePath, fetched)
  }, [fetched, session.worktreePath])
  const previous = lastListings.get(session.worktreePath)
  const listed = fetched ?? previous ?? NO_FILES
  const editorTemplate = externalEditor.template
  const menu: TreeMenu = {
    onCopyPath: (path, absolute) =>
      void copyToClipboard(absolute ? absolutePathOf(session.worktreePath, path) : path),
    onReference:
      onReference === undefined ? undefined : (path) => onReference(path === "" ? "./" : path),
    onReveal: (folder) =>
      void openWorkFolder({ payload: { sessionId: session.id, projectId: null, folder } }),
    externalEditor:
      editorTemplate === undefined
        ? undefined
        : {
            name: externalEditor.name,
            href: (path) => editorUrl(editorTemplate, session.worktreePath, path),
          },
  }
  const tree = (files: ReadonlyArray<string>) => (
    <FileTree
      onAction={readOnly ? undefined : setEntryAction}
      menu={menu}
      folders={madeFolders}
      files={files}
      changes={changes}
      active={snapshot.tabs.active}
      expanded={snapshot.expanded}
      onExpandedChange={(next) => workspace.setExpanded(next)}
      onOpen={(path) => {
        setListAsked(false)
        workspace.open(path)
      }}
      icons={preferences.fileIcons}
    />
  )
  const tracked = (path: string) =>
    listed.some((file) => isUnder(file, path) && changes.files.get(file) !== "create")

  const afterEntry = (result: EntryResult) => {
    if (result.kind === "new") {
      if (result.entry === "folder") {
        setMadeFolders((current) => [...current, result.path])
        workspace.expand([...ancestorsOf(result.path), result.path])
      } else open(result.path)
      return
    }
    const affected = snapshot.tabs.open.filter((path) =>
      isUnder(path, result.kind === "rename" ? result.from : result.path),
    )
    for (const path of affected) workspace.close(path)
    if (result.kind === "rename") {
      for (const path of affected) workspace.open(movedPath(path, result.from, result.to))
    }
  }

  const refresh = () => {
    refreshFiles(session.id)
    void workspace.poll()
  }

  const nameRows = shownNames.map((path, index) => (
    <FileRow
      key={path}
      id={`${namesId}-${index}`}
      role="option"
      path={path}
      kind={changes.files.get(path)}
      current={fieldFocused && path === pickedName}
      onOpen={() => open(path)}
    />
  ))

  return (
    <div ref={body} className="flex min-h-0 min-w-0 flex-1">
      <div
        ref={treeColumn}
        className={cn(
          "relative flex min-h-0 flex-col",
          beside ? "shrink-0 border-r border-(--frame) [--pane-end:0px]" : "min-w-0 flex-1",
          !listVisible && "hidden",
        )}
        style={beside ? { width: treeWidth ?? TREE_DEFAULT_WIDTH } : undefined}
      >
        <PaneHeader className="pl-1.5">
          <div className="relative min-w-0 flex-1">
            <Input
              ref={field}
              role="combobox"
              aria-label="Find a file or text"
              aria-expanded={shownNames.length > 0}
              aria-controls={namesId}
              aria-activedescendant={
                pickedName === undefined
                  ? undefined
                  : `${namesId}-${shownNames.indexOf(pickedName)}`
              }
              title={`Find a file (${modShortcut("P")}) or text (${modShortcut("Shift+F")})`}
              placeholder="Find a file or text"
              value={query}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => ask(event.target.value)}
              onKeyDown={onFieldKey}
              onFocus={() => setFieldFocused(true)}
              onBlur={() => setFieldFocused(false)}
              className={cn(
                "h-7 rounded-[10px] border-transparent bg-muted px-2 text-2sm md:text-2sm dark:bg-popover",
                searching && "pr-8",
              )}
            />
            {searching && (
              <Hint label="Stop searching (Esc)">
                <button
                  type="button"
                  aria-label="Stop searching"
                  onClick={leaveSearch}
                  className="absolute inset-y-0 right-0.5 my-auto flex size-6 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </Hint>
            )}
          </div>
          {!readOnly && (
            <IconButton
              variant="ghost"
              size="icon-sm"
              label="New file"
              className="text-muted-foreground"
              onClick={() => setEntryAction({ kind: "new", folder: "" })}
            >
              <Plus />
            </IconButton>
          )}
          <DropdownMenu>
            <Hint label="More">
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="More for the files"
                  className="text-muted-foreground"
                >
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
            </Hint>
            <DropdownMenuContent align="end" className="w-60" onCloseAutoFocus={onCloseAutoFocus}>
              {!readOnly && (
                <>
                  <DropdownMenuItem
                    onSelect={() => {
                      setReplacing(true)
                      after(find)
                    }}
                  >
                    <Replace />
                    Search and replace
                    <DropdownMenuShortcut>{shortcutLabel("files.replace")}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setEntryAction({ kind: "new", folder: "" })}>
                    <FilePlus />
                    New file
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => setEntryAction({ kind: "new", folder: "", entry: "folder" })}
                  >
                    <FolderPlus />
                    New folder
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem
                disabled={snapshot.expanded.length === 0}
                onSelect={() => workspace.setExpanded([])}
              >
                <FoldVertical />
                Collapse all
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={refresh}>
                <RefreshCw />
                Refresh
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => menu.onReveal("")}>
                <FolderOpen />
                Open the folder
              </DropdownMenuItem>
              {beside && (
                <DropdownMenuItem onSelect={() => setTreeShown(false)}>
                  <PanelLeft />
                  Hide the list
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </PaneHeader>
        <PaneWell>
          {searching ? (
            <FileSearch
              sessionId={session.id}
              query={query}
              icons={preferences.fileIcons}
              names={
                nameRows.length > 0 && (
                  <>
                    <SectionLabel>Files</SectionLabel>
                    <div id={namesId} role="listbox" aria-label="Files" className="px-1">
                      {nameRows}
                    </div>
                    {shownNames.length < names.length && (
                      <Button
                        variant="ghost"
                        size="xs"
                        className="mx-1 text-muted-foreground"
                        onClick={() => setAllNames(true)}
                      >
                        Show all {names.length}
                      </Button>
                    )}
                  </>
                )
              }
              replacing={replacing && !readOnly}
              onReplacingChange={readOnly ? undefined : setReplacing}
              isDirty={(path) => workspace.isDirty(path)}
              onReplaced={refresh}
              writeBack={(request) => write({ payload: { sessionId: session.id, ...request } })}
              onReveal={(path, line, column, length) => {
                setListAsked(false)
                workspace.expand(ancestorsOf(path))
                workspace.reveal(path, line, column, length)
              }}
            />
          ) : (
            <>
              <ChangedFiles files={changes.files} active={snapshot.tabs.active} onOpen={open} />
              {nameRows.length > 0 && (
                <section className="flex max-h-[30%] shrink-0 flex-col">
                  <SectionLabel>Open now</SectionLabel>
                  <ScrollArea className="min-h-0">
                    <div id={namesId} role="listbox" aria-label="Open now" className="px-1">
                      {nameRows}
                    </div>
                  </ScrollArea>
                </section>
              )}
              {(changes.files.size > 0 || nameRows.length > 0) && (
                <SectionLabel>All files</SectionLabel>
              )}
              <AsyncView
                result={listing}
                errorTitle="Could not list the files"
                loading={previous === undefined ? undefined : tree(previous)}
              >
                {(value) => tree(value.files)}
              </AsyncView>
            </>
          )}
        </PaneWell>
        {beside && (
          <ResizeHandle
            edge="end"
            label="Resize the list"
            value={treeWidth ?? undefined}
            min={TREE_MIN_WIDTH}
            max={() => (body.current?.offsetWidth ?? 0) - EDITOR_MIN_WIDTH}
            measure={() => treeColumn.current?.offsetWidth ?? TREE_DEFAULT_WIDTH}
            onResize={setTreeWidth}
            onReset={() => setTreeWidth(null)}
            className="-right-1"
          />
        )}
      </div>
      {editorVisible && (
        <EditorPane
          session={session}
          workspace={workspace}
          snapshot={snapshot}
          readOnly={readOnly}
          icons={preferences.fileIcons}
          previewModes={previewModes}
          onPreviewModesChange={setPreviewModes}
          onBack={wide ? undefined : () => setListAsked(true)}
          onShowList={wide && !treeShown ? () => setTreeShown(true) : undefined}
          onReference={
            onReference === undefined
              ? undefined
              : (path) => onReference(workspace.referenceOf(path))
          }
        />
      )}
      <EntryDialog
        sessionId={session.id}
        action={entryAction}
        files={listed}
        tracked={tracked}
        dirty={(path) =>
          snapshot.tabs.open.some((open) => isUnder(open, path) && workspace.isDirty(open))
        }
        onClose={() => setEntryAction(undefined)}
        onDone={afterEntry}
      />
    </div>
  )
}
