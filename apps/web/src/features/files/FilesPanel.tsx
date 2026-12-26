import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { DEFAULT_EDITOR_PREFERENCES, type Session } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { FilePlus, FolderTree, PanelLeft, RefreshCw, Search, TextSearch } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { AsyncView } from "@/components/AsyncView"
import { ResizeHandle } from "@/components/ResizeHandle"
import { Button } from "@/components/ui/button"
import { sessionDiffAtom } from "@/features/session/atoms"
import { PaneHeader, PaneWell } from "@/features/session/panel/Pane"
import { useStoredFlag } from "@/features/terminal/dock"
import { useStoredWidth } from "@/lib/resize"
import { openWorkFolderAtom } from "@/features/system/atoms"
import { copyToClipboard } from "@/lib/clipboard"
import { editorUrl } from "@/lib/editor"
import { modShortcut } from "@/lib/shortcuts"
import {
  editorPreferencesAtom,
  fileListAtom,
  fileVersionsAtom,
  readFileAtom,
  writeFileAtom,
  fileGitStateAtom,
} from "./atoms.ts"
import { EditorPane } from "./EditorPane.tsx"
import { EntryDialog, type EntryResult } from "./EntryDialog.tsx"
import { absolutePathOf, type EntryAction, isUnder, movedPath } from "./entries.ts"
import { FileFinder } from "./FileFinder.tsx"
import { FileSearch } from "./FileSearch.tsx"
import { FileTree, type TreeMenu } from "./FileTree.tsx"
import { onOpenFileRequest, takeFilesAction, takeOpenFileRequest } from "./openRequest.ts"
import { useExternalEditor } from "./useExternalEditor.ts"
import { ancestorsOf, treeChanges } from "./tree.ts"
import { anyUnsaved, workspaceFor } from "./workspace.ts"

const POLL_MS = 2000
const NO_FILES: ReadonlyArray<string> = []
const lastListings = new Map<string, ReadonlyArray<string>>()
const TREE_MIN_WIDTH = 160
const TREE_DEFAULT_WIDTH = 240
const EDITOR_MIN_WIDTH = 240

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
  const diff = useAtomValue(sessionDiffAtom(session.id))
  const refreshListing = useAtomRefresh(fileListAtom(session.id))
  const refreshDiff = useAtomRefresh(sessionDiffAtom(session.id))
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
    refreshListing()
    refreshDiff()
  }, [snapshot.revision, refreshListing, refreshDiff])

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void workspace.poll()
    }
    const timer = window.setInterval(tick, POLL_MS)
    window.addEventListener("focus", tick)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", tick)
    }
  }, [workspace])

  const [treeShown, setTreeShown] = useStoredFlag("humanity.files-tree", true)
  const [finder, setFinder] = useState({ open: false, asked: 0 })
  const find = useCallback(() => setFinder(({ asked }) => ({ open: true, asked: asked + 1 })), [])
  const [searching, setSearching] = useState(false)
  const [entryAction, setEntryAction] = useState<EntryAction>()
  const [replacing, setReplacing] = useState(false)
  const [madeFolders, setMadeFolders] = useState<ReadonlyArray<string>>([])
  const externalEditor = useExternalEditor()
  const openWorkFolder = useAtomSet(openWorkFolderAtom, { mode: "promiseExit" })

  const editing = snapshot.tabs.open.length > 0
  const treeVisible = treeShown || !editing
  const treeFills = treeVisible && !editing
  const [treeWidth, setTreeWidth] = useStoredWidth("humanity.files-tree-width")
  const body = useRef<HTMLDivElement>(null)
  const treeColumn = useRef<HTMLDivElement>(null)

  const changes = useMemo(
    () => treeChanges(AsyncResult.isSuccess(diff) ? diff.value.files : []),
    [diff],
  )

  const open = (path: string) => {
    workspace.expand(ancestorsOf(path))
    workspace.open(path, { focus: true })
  }

  useEffect(() => {
    const take = () => {
      const action = takeFilesAction(session.id)
      if (action === "quickOpen") find()
      if (action === "search" || action === "replace") {
        setTreeShown(true)
        setSearching(true)
        setReplacing(action === "replace")
      }
      const request = takeOpenFileRequest(session.id)
      if (request === undefined) return
      workspace.expand(ancestorsOf(request.path))
      if (request.line === null) workspace.open(request.path, { focus: true })
      else workspace.reveal(request.path, request.line, request.column ?? 1, 0)
    }
    take()
    return onOpenFileRequest((sessionId) => {
      if (sessionId === session.id) take()
    })
  }, [find, session.id, setTreeShown, workspace])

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
      onOpen={(path) => workspace.open(path)}
      icons={preferences.fileIcons}
    />
  )
  const tracked = (path: string) =>
    listed.some((file) => isUnder(file, path) && changes.files.get(file) !== "create")

  const afterEntry = (result: EntryResult) => {
    refreshListing()
    refreshDiff()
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

  return (
    <>
      <PaneHeader className="justify-between" inert={finder.open}>
        <span className="flex min-w-0 items-center gap-1.5 font-medium">
          <FolderTree className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">Files</span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={find}
            aria-label="Go to a file"
            title={`Go to a file (${modShortcut("P")})`}
          >
            <Search />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              setTreeShown(true)
              setSearching(!searching)
            }}
            aria-label={searching ? "Show the tree" : "Search in files"}
            aria-pressed={searching}
            title={`Search in files (${modShortcut("Shift+F")})`}
          >
            <TextSearch />
          </Button>
          {!readOnly && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setEntryAction({ kind: "new", folder: "" })}
              aria-label="New file"
              title="New file"
            >
              <FilePlus />
            </Button>
          )}
          {editing && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setTreeShown(!treeShown)}
              aria-label={treeShown ? "Hide the tree" : "Show the tree"}
              aria-pressed={treeShown}
              title={treeShown ? "Hide the tree" : "Show the tree"}
            >
              <PanelLeft />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              refreshListing()
              refreshDiff()
              void workspace.poll()
            }}
            aria-label="Refresh"
            title="Refresh"
          >
            <RefreshCw />
          </Button>
        </div>
      </PaneHeader>
      <PaneWell ref={body} className="flex-row" inert={finder.open}>
        {treeVisible && (
          <div
            ref={treeColumn}
            className={cn(
              "relative flex min-h-0 flex-col",
              treeFills ? "min-w-0 flex-1" : "shrink-0 border-r",
            )}
            style={treeFills ? undefined : { width: treeWidth ?? TREE_DEFAULT_WIDTH }}
          >
            {searching ? (
              <FileSearch
                sessionId={session.id}
                icons={preferences.fileIcons}
                replacing={replacing && !readOnly}
                onReplacingChange={readOnly ? undefined : setReplacing}
                isDirty={(path) => workspace.isDirty(path)}
                onReplaced={() => {
                  refreshListing()
                  refreshDiff()
                  void workspace.poll()
                }}
                writeBack={(request) => write({ payload: { sessionId: session.id, ...request } })}
                onReveal={(path, line, column, length) => {
                  workspace.expand(ancestorsOf(path))
                  workspace.reveal(path, line, column, length)
                }}
              />
            ) : (
              <AsyncView
                result={listing}
                errorTitle="Could not list the files"
                loading={previous === undefined ? undefined : tree(previous)}
              >
                {(value) => tree(value.files)}
              </AsyncView>
            )}
            {!treeFills && (
              <ResizeHandle
                edge="end"
                label="Resize the tree"
                value={treeWidth ?? undefined}
                min={TREE_MIN_WIDTH}
                max={() => (body.current?.offsetWidth ?? 0) - EDITOR_MIN_WIDTH}
                measure={() => treeColumn.current?.offsetWidth ?? TREE_DEFAULT_WIDTH}
                onResize={setTreeWidth}
                onReset={() => setTreeWidth(null)}
              />
            )}
          </div>
        )}
        {!treeFills && (
          <EditorPane
            session={session}
            workspace={workspace}
            snapshot={snapshot}
            readOnly={readOnly}
            icons={preferences.fileIcons}
            onReference={
              onReference === undefined
                ? undefined
                : (path) => onReference(workspace.referenceOf(path))
            }
          />
        )}
      </PaneWell>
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
      {finder.open && (
        <FileFinder
          key={finder.asked}
          sessionId={session.id}
          recent={snapshot.tabs.open}
          icons={preferences.fileIcons}
          onPick={open}
          onClose={() => setFinder(({ asked }) => ({ open: false, asked }))}
        />
      )}
    </>
  )
}
