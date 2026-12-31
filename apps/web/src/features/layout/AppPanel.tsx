import { cn } from "cn"
import { lazy, type ReactNode, Suspense, useMemo, useRef } from "react"
import { ResizeHandle } from "@/components/ResizeHandle"
import { useSidebarYields } from "@/components/ui/sidebar"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { useTool } from "@/features/workflow/useWorkflow"
import { useIsBelowWidth } from "@/hooks/use-below-width"
import { useStoredWidth } from "@/lib/resize"
import { appPanel, type AppPanelRequest } from "./appPanelState.ts"
import { AtWindowCorner, SharedWindow } from "./pane.ts"

const ActivityPanel = lazy(() => import("@/features/activity/ActivityPanel"))
const ImportPanel = lazy(() => import("@/features/imports/ImportPanel"))
const MergePanel = lazy(() => import("@/features/merge-simulator/MergePanel"))
const BookmarksPanel = lazy(() => import("@/features/library/BookmarksPanel"))

const DEFAULT_WIDTH = 480
const MIN_WIDTH = 320
const MAX_SHARE = 0.6
/** Below this the panel covers the page instead of sharing the window with it. */
const BESIDE_MIN_WIDTH = 768

const IMPORT: PaletteCommand = {
  id: "imports.open",
  title: "Continue a conversation from the terminal",
  group: "New",
  keywords: ["import", "claude", "codex", "cli", "resume", "session"],
  run: () => appPanel.show({ kind: "import" }),
}

const ACTIVITY: PaletteCommand = {
  id: "activity.map",
  title: "See which files the agents work on",
  group: "General",
  keywords: ["activity", "map", "overlap", "conflict", "worktree"],
  run: () => appPanel.show({ kind: "activity" }),
}

const MERGE: PaletteCommand = {
  id: "merge.try",
  title: "Try a merge",
  group: "General",
  keywords: ["merge", "simulator", "branches", "combine", "conflict"],
  run: () => appPanel.show({ kind: "merge" }),
}

const BOOKMARKS: PaletteCommand = {
  id: "bookmarks.open",
  title: "Bookmarks",
  group: "View",
  keywords: ["saved", "messages", "notes", "favorites"],
  run: () => appPanel.show({ kind: "bookmarks" }),
}

const NAMES: Readonly<Record<AppPanelRequest["kind"], string>> = {
  activity: "What the agents work on",
  import: "Continue from the terminal",
  merge: "Try a merge",
  bookmarks: "Bookmarks",
}

/** The page, with the app's own panel at its side while one is open. */
export function WithAppPanel({
  hidden,
  children,
}: {
  readonly hidden: boolean
  readonly children: ReactNode
}) {
  const maps = useTool("mergeTools")
  const library = useTool("library")
  usePaletteCommands(
    "app-panel",
    useMemo(
      () => [IMPORT, ...(maps ? [ACTIVITY, MERGE] : []), ...(library ? [BOOKMARKS] : [])],
      [maps, library],
    ),
  )
  const asked = appPanel.use()
  const offered = { import: true, activity: maps, merge: maps, bookmarks: library }
  const request = hidden || asked === undefined || !offered[asked.kind] ? undefined : asked
  const covers = useIsBelowWidth(BESIDE_MIN_WIDTH)
  const [stored, setWidth] = useStoredWidth("humanity.appPanelWidth")
  const width = Math.max(MIN_WIDTH, stored ?? DEFAULT_WIDTH)
  const row = useRef<HTMLDivElement>(null)
  const beside = request !== undefined && !covers
  useSidebarYields(request !== undefined)
  const leave = () => {
    if (covers) appPanel.close()
  }
  return (
    <div ref={row} className="relative flex min-h-0 min-w-0 flex-1">
      <SharedWindow value={beside}>
        <AtWindowCorner value={!beside}>
          <div className="relative flex min-w-0 flex-1 flex-col">{children}</div>
        </AtWindowCorner>
      </SharedWindow>
      {request !== undefined && (
        <aside
          aria-label={NAMES[request.kind]}
          className={cn(
            "panel flex min-h-0 animate-in flex-col duration-150 ease-out fade-in-0 slide-in-from-right-3",
            covers
              ? "absolute inset-x-0 top-12 bottom-0 z-30 border-t"
              : "relative shrink-0 border-l [--pane-drag:drag] [--pane-end:var(--titlebar-controls)] [--pane-height:3rem]",
          )}
          style={covers ? undefined : { width, maxWidth: `${MAX_SHARE * 100}%` }}
        >
          {!covers && (
            <ResizeHandle
              edge="start"
              label="Resize the panel"
              value={width}
              min={MIN_WIDTH}
              max={() => (row.current?.clientWidth ?? 0) * MAX_SHARE}
              measure={() => width}
              onResize={setWidth}
              onReset={() => setWidth(null)}
            />
          )}
          <Suspense fallback={null}>
            <Content
              key={JSON.stringify(request)}
              request={request}
              onClose={appPanel.close}
              leave={leave}
            />
          </Suspense>
        </aside>
      )}
    </div>
  )
}

function Content({
  request,
  onClose,
  leave,
}: {
  readonly request: AppPanelRequest
  readonly onClose: () => void
  readonly leave: () => void
}) {
  switch (request.kind) {
    case "activity":
      return <ActivityPanel initial={request.projectId} onClose={onClose} leave={leave} />
    case "import":
      return <ImportPanel initial={request.projectId} onClose={onClose} />
    case "merge":
      return <MergePanel request={request} onClose={onClose} leave={leave} />
    case "bookmarks":
      return <BookmarksPanel projectId={request.projectId} onClose={onClose} leave={leave} />
  }
}
