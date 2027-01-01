import { cn } from "cn"
import {
  type CSSProperties,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react"
import { ResizeHandle } from "@/components/ResizeHandle"
import { useSidebarYields } from "@/components/ui/sidebar"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { useTool } from "@/features/workflow/useWorkflow"
import { useIsBelowWidth } from "@/hooks/use-below-width"
import { useStoredWidth } from "@/lib/resize"
import { appPanel, type AppPanelRequest } from "./appPanelState.ts"
import { AtWindowCorner, CLEAR_OF_CONTROLS, OuterEdge, SharedWindow } from "./pane.ts"
import { useWidthOf } from "./useWidthOf.ts"

const ActivityPanel = lazy(() => import("@/features/activity/ActivityPanel"))
const ImportPanel = lazy(() => import("@/features/imports/ImportPanel"))
const MergePanel = lazy(() => import("@/features/merge-check/MergePanel"))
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
  keywords: ["merge", "branches", "combine", "conflict"],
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
  const [rail, setRail] = useState<HTMLElement | null>(null)
  const [corner, setCorner] = useState<HTMLElement | null>(null)
  const [attachRail, railWidth] = useWidthOf()
  const [attachCorner, cornerWidth] = useWidthOf()
  const placeRail = useCallback(
    (node: HTMLDivElement | null) => {
      setRail(node)
      attachRail(node)
    },
    [attachRail],
  )
  const edge = useMemo(() => (beside ? { rail, corner } : undefined), [beside, rail, corner])
  const leave = () => {
    if (covers) appPanel.close()
  }
  return (
    <div ref={row} className="relative flex min-h-0 min-w-0 flex-1">
      <SharedWindow value={beside}>
        <AtWindowCorner value={!beside}>
          <OuterEdge value={edge}>
            <div className="relative flex min-w-0 flex-1 flex-col">{children}</div>
          </OuterEdge>
        </AtWindowCorner>
      </SharedWindow>
      {request !== undefined && (
        <aside
          aria-label={NAMES[request.kind]}
          className={cn(
            "panel settings-fields flex min-h-0 animate-in flex-col duration-150 ease-out fade-in-0 slide-in-from-right-3",
            covers
              ? "absolute inset-x-0 top-12 bottom-0 z-30 border-t"
              : "relative shrink-0 border-l [--pane-drag:drag] [--pane-height:3rem]",
            railWidth > 0 &&
              "after:pointer-events-none after:absolute after:top-12 after:right-0 after:bottom-0 after:w-px after:bg-(--frame)",
          )}
          style={
            covers
              ? undefined
              : ({
                  width,
                  maxWidth: `${MAX_SHARE * 100}%`,
                  "--pane-end": `max(0px, max(var(--titlebar-controls), ${cornerWidth}px) - ${railWidth}px)`,
                } as CSSProperties)
          }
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
      {beside && (
        <>
          <div ref={placeRail} className="flex shrink-0" />
          <div
            className="titlebar absolute top-0 right-0 z-20 flex h-12 items-center has-[>:empty]:hidden"
            ref={attachCorner}
            style={{ paddingRight: CLEAR_OF_CONTROLS }}
          >
            <div ref={setCorner} className="flex items-center pl-2" />
          </div>
        </>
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
