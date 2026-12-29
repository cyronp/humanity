import { lazy, type ReactNode, Suspense, useMemo, useRef } from "react"
import { ResizeHandle } from "@/components/ResizeHandle"
import { useSidebarYields } from "@/components/ui/sidebar"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { useTool } from "@/features/workflow/useWorkflow"
import { useIsBelowWidth } from "@/hooks/use-below-width"
import { useStoredWidth } from "@/lib/resize"
import { appPanel } from "./appPanelState.ts"
import { SharedWindow } from "./pane.ts"

const ActivityPanel = lazy(() => import("@/features/activity/ActivityPanel"))
const ImportPanel = lazy(() => import("@/features/imports/ImportPanel"))

const DEFAULT_WIDTH = 416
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

/** The page, with the app's own panel at its side while one is open. */
export function WithAppPanel({
  hidden,
  children,
}: {
  readonly hidden: boolean
  readonly children: ReactNode
}) {
  const maps = useTool("mergeTools")
  usePaletteCommands(
    "app-panel",
    useMemo(() => (maps ? [IMPORT, ACTIVITY] : [IMPORT]), [maps]),
  )
  const asked = appPanel.use()
  const request = hidden || (asked?.kind === "activity" && !maps) ? undefined : asked
  const covers = useIsBelowWidth(BESIDE_MIN_WIDTH)
  const [stored, setWidth] = useStoredWidth("humanity.appPanelWidth")
  const width = Math.max(MIN_WIDTH, stored ?? DEFAULT_WIDTH)
  const row = useRef<HTMLDivElement>(null)
  useSidebarYields(request !== undefined)
  const leave = () => {
    if (covers) appPanel.close()
  }
  return (
    <div ref={row} className="relative flex min-h-0 min-w-0 flex-1">
      <SharedWindow value={request !== undefined && !covers}>
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </SharedWindow>
      {request !== undefined && (
        <aside
          aria-label={request.kind === "activity" ? "What the agents work on" : "Import"}
          className="panel relative z-30 mt-12 flex min-h-0 shrink-0 flex-col border-t border-l max-md:absolute max-md:inset-x-0 max-md:top-12 max-md:bottom-0 max-md:mt-0 max-md:border-l-0"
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
            {request.kind === "activity" ? (
              <ActivityPanel
                key={request.projectId}
                initial={request.projectId}
                onClose={appPanel.close}
                leave={leave}
              />
            ) : (
              <ImportPanel
                key={request.projectId}
                initial={request.projectId}
                onClose={appPanel.close}
              />
            )}
          </Suspense>
        </aside>
      )}
    </div>
  )
}
