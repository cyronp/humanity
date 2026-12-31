import { useAtomValue } from "@effect/atom-react"
import {
  DEFAULT_BROWSER_PREFERENCES,
  terminalLabel,
  type TerminalOwner,
  terminalOwnerKey,
} from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { Maximize2, Minimize2, PanelRight, SquareTerminal } from "lucide-react"
import {
  type CSSProperties,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  type PaletteCommand,
  type PaletteResultsProps,
  usePaletteCommands,
} from "@/features/palette/registry"
import { ResizeHandle } from "@/components/ResizeHandle"
import { browserPreferencesAtom } from "@/features/browser/atoms"
import {
  browserDefaultsOf,
  onPreviewOpen,
  setBrowserDefaults,
  setLinkTarget,
} from "@/features/browser/browser"

import { onOpenFileRequest } from "@/features/files/openRequest"
import type { TerminalFileOpener } from "@/features/terminal/TerminalView"
import { ServerResults } from "@/features/browser/ServerResults"
import { useAppHeaderEnds, useAppHeaderInsets } from "@/features/layout/AppHeader"
import { WidePanel } from "@/features/layout/panelWidth"
import { RailButton } from "@/components/RailButton"
import { onGuestArrival } from "@/features/session/panel/guests"
import { onGitViewRequest } from "@/features/session/panel/gitViewRequest"
import {
  closeTool,
  openBeside,
  openTool,
  type GuestTool,
  type RailTool,
  fitShelf,
  SHELF_LABELS,
  SHELF_SHORTCUTS,
  SHELF_TOOLS,
  shelfMemory,
  type ShelfState,
  type ShelfTool,
  shelfTools,
  toggleTool,
} from "@/features/session/panel/shelf"
import {
  ABOVE_MIN_HEIGHT,
  DOCK_DEFAULT_HEIGHT,
  DOCK_HEIGHT_KEY,
  DOCK_MIN_HEIGHT,
  openDocks,
  RAIL_SHOWN_KEY,
  useStoredFlag,
  useTerminalPlace,
} from "@/features/terminal/dock"
import { terminalsAtom } from "@/features/terminal/atoms"
import { terminalCommand } from "@/features/terminal/keys"
import { controlShortcut, isMac, shortcutLabel } from "@/lib/shortcuts"
import {
  onOpenTerminalDock,
  onShowTerminal,
  type ShowTerminalRequest,
  showTerminal,
} from "@/features/terminal/showTerminal"
import type { DockCommands } from "@/features/terminal/TerminalDock"

const loadTerminalDock = () => import("@/features/terminal/TerminalDock")

const TerminalDock = lazy(() =>
  loadTerminalDock().then((module) => ({ default: module.TerminalDock })),
)
import { setFocusMode, useFocusMode } from "@/features/focus/focusState"
import { BASE_MS, EASE_OUT, prefersReducedMotion, SLOW_MS } from "@/lib/motion"
import { preloadWhenIdle } from "@/lib/preload"
import { useStoredWidth } from "@/lib/resize"
import { useThreadMemory } from "@/lib/threadMemory"
import { useShortcut } from "@/lib/useShortcut"
import { IconButton } from "@/components/IconButton"
import { useSidebarYields } from "@/components/ui/sidebar"
import { useIsBelowWidth } from "@/hooks/use-below-width"
import { useIsActivePane } from "@/lib/activePane"
import { PaneOwner, useSharesWindow } from "./pane.ts"

const SHELF_KEYWORDS: Readonly<Record<RailTool, ReadonlyArray<string>>> = {
  files: ["editor", "tree", "explorer"],
  git: ["commit", "push", "pull request", "changes", "diff", "commits", "checks", "merge"],
  browser: ["preview", "localhost", "web", "page"],
}

const DOCK_WIDTH = "clamp(480px, 40%, 640px)"
const DOCK_WIDE_WIDTH = "max(684px, 55%)"
const DOCK_MIN_WIDTH = 320
const TITLEBAR_TOOLS_WIDTH = 280
const BESIDE_MIN_WIDTH = 768
const CHAT_MIN_WIDTH = 440
const SHELF_SLIDE_MS = SLOW_MS

export interface PanelProps {
  readonly tool: ShelfTool
  readonly split: ShelfTool | undefined
  readonly visible: boolean
  readonly onClose: (tool: ShelfTool) => void
  /** Uncovers the chat, for something shown there. Undefined where the two are side by side. */
  readonly onLeave: (() => void) | undefined
}

const RETAINED_PANEL =
  "pointer-events-none fixed top-0 left-[-200vw] flex h-dvh w-[min(55vw,60rem)] flex-col"

const FROM_RIGHT = "animate-in fade-in-0 slide-in-from-right-3 duration-150 ease-out"
const FROM_BELOW = "animate-in fade-in-0 slide-in-from-bottom-3 duration-150 ease-out"

const NO_GUESTS: ReadonlyArray<GuestTool> = []

const ignoreWidePanel = () => undefined

const keyOf = (tool: ShelfTool): string | undefined => {
  const id = SHELF_SHORTCUTS[tool]
  return id === undefined ? undefined : shortcutLabel(id)
}

const shelves = shelfMemory(() => window.matchMedia("(min-width: 1024px)").matches)

const roomAbove = (chat: HTMLElement | null) => {
  const above = chat?.firstElementChild
  if (chat === null || above == null) return 0
  const kept = parseFloat(getComputedStyle(above).minHeight) || 0
  return chat.offsetHeight - Math.max(0, kept - ABOVE_MIN_HEIGHT)
}

const useShelf = (owner: string, tools: ReadonlyArray<ShelfTool>) => {
  const [kept, changeKept] = useThreadMemory(shelves, owner)
  const shelf = useMemo(() => fitShelf(kept, tools), [kept, tools])
  const change = useCallback(
    (next: (shelf: ShelfState) => ShelfState) =>
      changeKept((current) => next(fitShelf(current, tools))),
    [changeKept, tools],
  )
  return [shelf, change] as const
}

export function WorkspaceFrame({
  terminals,
  header,
  rail,
  panel,
  tools = SHELF_TOOLS,
  guests = NO_GUESTS,
  children,
}: {
  readonly terminals:
    | {
        readonly owner: TerminalOwner
        readonly unavailable?: string | undefined
        readonly files?: TerminalFileOpener | undefined
      }
    | undefined
  readonly header: (actions: ReactNode) => ReactNode
  readonly rail?:
    | ((
        shelf: ShelfState,
        onSelect: (tool: ShelfTool) => void,
        onSplit: (tool: ShelfTool) => void,
      ) => ReactNode)
    | undefined
  readonly panel?: ((props: PanelProps) => ReactNode) | undefined
  readonly tools?: ReadonlyArray<RailTool> | undefined
  /** Tools that are only on the shelf once something opened them. */
  readonly guests?: ReadonlyArray<GuestTool> | undefined
  readonly children: ReactNode
}) {
  const owner = terminals === undefined ? "" : terminalOwnerKey(terminals.owner)
  useEffect(() => preloadWhenIdle(loadTerminalDock), [])
  const active = useIsActivePane()
  const shared = useSharesWindow()
  const smallWindow = useIsBelowWidth(BESIDE_MIN_WIDTH)
  const [rowWidth, setRowWidth] = useState<number>()
  const [railWidth, setRailWidth] = useState(0)
  const [columnWidth, setColumnWidth] = useState<number>()
  const [measuredShared, setMeasuredShared] = useState(false)
  const measured = !shared || rowWidth !== undefined
  // A phone has no room beside the chat.
  const narrow = shared
    ? measuredShared && rowWidth !== undefined && rowWidth < BESIDE_MIN_WIDTH
    : smallWindow
  const cramped = shared && narrow
  const [wasCramped, setWasCramped] = useState(cramped)
  const [askedOver, setAskedOver] = useState(false)
  if (wasCramped !== cramped) {
    setWasCramped(cramped)
    setAskedOver(false)
  }
  const fitting = useMemo((): ReadonlyArray<ShelfTool> => [...tools, ...guests], [tools, guests])
  const [storedShelf, changeStoredShelf] = useShelf(owner, fitting)
  const steppedAside = cramped && !askedOver
  const shelf = steppedAside ? { ...storedShelf, open: false } : storedShelf
  const changeShelf = useCallback(
    (change: (shelf: ShelfState) => ShelfState) => {
      setAskedOver(true)
      changeStoredShelf((current) => change(steppedAside ? { ...current, open: false } : current))
    },
    [changeStoredShelf, steppedAside],
  )
  const [storedRailShown, setRailShown] = useStoredFlag(RAIL_SHOWN_KEY, true)
  const focusing = useFocusMode()
  const railShown = storedRailShown && rail !== undefined && !focusing
  const [widePanel, setWidePanel] = useState(false)
  const [chat, setChat] = useState<HTMLDivElement | null>(null)
  const [chatWidth, setChatWidth] = useState<number | null>(null)
  const [shelfWasShown, setShelfWasShown] = useState(railShown)
  const [shelfClosing, setShelfClosing] = useState(false)
  if (shelfWasShown !== railShown) {
    setShelfWasShown(railShown)
    setShelfClosing(!railShown && chatWidth !== 0 && !prefersReducedMotion())
  }
  const shelfMounted = railShown || shelfClosing
  const panelOpen = shelf.open && shelfMounted && panel !== undefined && measured
  const [terminalsOpen, changeTerminalsOpen] = useThreadMemory(openDocks, owner)
  const [storedPlace, setPlace] = useTerminalPlace()
  const place = narrow ? "bottom" : storedPlace
  const railed = rail !== undefined
  const terminalShown =
    terminals !== undefined &&
    terminalsOpen &&
    !focusing &&
    measured &&
    (place === "bottom" || !railed || shelfMounted)
  const terminalInDock = terminalShown && place === "right"
  const dockOpen = panelOpen || terminalInDock
  const dockMounted = shelfMounted || terminalInDock
  const maximized = dockOpen && shelfMounted && shelf.maximized === true
  useSidebarYields(dockOpen)
  const [terminalHeight, setTerminalHeight] = useStoredWidth(DOCK_HEIGHT_KEY)
  const terminalArea = useRef<HTMLDivElement>(null)
  const dockCommands = useRef<DockCommands | null>(null)
  const [newTerminalRequest, setNewTerminalRequest] = useState(0)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [showRequest, setShowRequest] = useState<ShowTerminalRequest>()

  const toggleRail = useCallback(() => {
    setFocusMode(false)
    setRailShown(!railShown)
  }, [railShown, setRailShown])

  const setTerminalsOpen = useCallback(
    (open: boolean) => {
      if (open) setFocusMode(false)
      changeTerminalsOpen(() => open)
      if (open && place === "right") setRailShown(true)
      changeStoredShelf((current) => {
        const covered = open ? place === "bottom" : !current.open
        return covered && current.maximized === true ? { ...current, maximized: false } : current
      })
    },
    [changeStoredShelf, changeTerminalsOpen, setRailShown, place],
  )
  const showTool = useCallback(
    (change: (shelf: ShelfState) => ShelfState) => {
      // Asking for a tool is asking to see it.
      setFocusMode(false)
      setRailShown(true)
      changeShelf(change)
    },
    [changeShelf, setRailShown],
  )
  const terminalsVisible =
    terminalsOpen && !focusing && (place === "bottom" || !railed || railShown)
  const toggleTerminals = () => setTerminalsOpen(!terminalsVisible)
  const moveTerminals = () => {
    const next = place === "right" ? "bottom" : "right"
    setPlace(next)
    if (next === "right") setRailShown(true)
    else if (maximized) changeShelf((current) => ({ ...current, maximized: false }))
  }

  useEffect(
    () => onOpenTerminalDock(owner, () => setTerminalsOpen(true)),
    [owner, setTerminalsOpen],
  )

  useEffect(
    () =>
      onShowTerminal(owner, (request) => {
        setTerminalsOpen(true)
        setShowRequest(request)
      }),
    [owner, setTerminalsOpen],
  )

  const browserPreferences = useAtomValue(browserPreferencesAtom)
  const { linkTarget, device, zoom, appearance } = AsyncResult.isSuccess(browserPreferences)
    ? browserPreferences.value
    : DEFAULT_BROWSER_PREFERENCES
  useEffect(() => setLinkTarget(linkTarget), [linkTarget])
  useEffect(
    () => setBrowserDefaults(browserDefaultsOf({ device, zoom, appearance })),
    [device, zoom, appearance],
  )

  const hasPanel = panel !== undefined
  const hasRail = rail !== undefined
  const hasTerminals = terminals !== undefined
  const toggleShown = (tool: RailTool) =>
    hasRail && hasPanel
      ? () => {
          if (panelOpen && railShown && shelfTools(shelf).includes(tool))
            changeShelf((current) => toggleTool(current, tool))
          else showTool((current) => openTool(current, tool))
        }
      : undefined
  useShortcut("tool.files", toggleShown("files"))
  useShortcut("tool.git", tools.includes("git") ? toggleShown("git") : undefined)
  useShortcut("tool.browser", toggleShown("browser"))
  const LocalServers = useCallback(
    (props: PaletteResultsProps) => <ServerResults thread={owner} {...props} />,
    [owner],
  )
  const paletteCommands = useMemo(
    (): ReadonlyArray<PaletteCommand> => [
      ...(hasTerminals
        ? [
            {
              id: "terminal.toggle",
              title: terminalsVisible ? "Hide the terminals" : "Show the terminals",
              group: "Terminal",
              keywords: ["dock", "shell", "console"],
              run: () => setTerminalsOpen(!terminalsVisible),
            },
            ...(narrow
              ? []
              : [
                  {
                    id: "terminal.move",
                    title:
                      storedPlace === "right"
                        ? "Move the terminal to the bottom"
                        : "Move the terminal to the right",
                    group: "Terminal",
                    keywords: ["dock", "position", "place"],
                    run: () => setPlace(storedPlace === "right" ? "bottom" : "right"),
                  },
                ]),
            {
              id: "terminal.new",
              title: "New terminal",
              group: "Terminal",
              keywords: ["shell", "tab"],
              run: () => {
                if (terminalsVisible) setNewTerminalRequest((request) => request + 1)
                else setTerminalsOpen(true)
              },
            },
            {
              id: "terminal.history",
              title: "Search command history",
              group: "Terminal",
              keywords: ["shell", "commands", "history", "recent", "ran"],
              run: () => {
                setTerminalsOpen(true)
                setHistoryOpen(true)
              },
            },
          ]
        : []),
      ...(hasRail
        ? [
            {
              id: "shelf.toggle",
              title: railShown ? "Hide the tool shelf" : "Show the tool shelf",
              group: "View",
              keywords: ["rail", "panel", "sidebar"],
              run: toggleRail,
            },
          ]
        : []),
      ...(hasRail && hasPanel
        ? tools.map((tool): PaletteCommand => ({
            id: `shelf.${tool}`,
            title: `Open ${SHELF_LABELS[tool]}`,
            group: "View",
            shortcut: keyOf(tool),
            keywords: ["tool", "shelf", tool, ...SHELF_KEYWORDS[tool]],
            run: () => showTool((current) => openTool(current, tool)),
          }))
        : []),
      ...(hasRail && hasPanel
        ? tools.map((tool): PaletteCommand => ({
            id: `shelf.${tool}.beside`,
            title: `Open ${SHELF_LABELS[tool]} beside`,
            group: "View",
            keywords: ["split", "side by side", "two", tool, ...SHELF_KEYWORDS[tool]],
            run: () => showTool((current) => openBeside(current, tool)),
          }))
        : []),
      ...(hasRail && hasPanel && dockOpen
        ? [
            {
              id: "shelf.maximize",
              title:
                shelf.maximized === true ? "Restore the tool panel" : "Maximize the tool panel",
              group: "View",
              keywords: ["full", "wide", "zoom", "shelf", "panel"],
              run: () =>
                showTool((current) => ({ ...current, maximized: current.maximized !== true })),
            },
          ]
        : []),
      ...(hasRail && hasPanel
        ? [
            {
              id: "browser.servers",
              title: "Open a local server",
              group: "View",
              keywords: ["localhost", "browser", "preview", "port", "dev server"],
              page: {
                title: "Open a local server",
                placeholder: "Search the servers running on this machine…",
                Results: LocalServers,
              },
            } satisfies PaletteCommand,
          ]
        : []),
    ],
    [
      LocalServers,
      dockOpen,
      hasPanel,
      hasRail,
      hasTerminals,
      narrow,
      railShown,
      setPlace,
      storedPlace,
      toggleRail,
      setTerminalsOpen,
      shelf.maximized,
      showTool,
      terminalsVisible,
      tools,
    ],
  )
  usePaletteCommands("workspace-frame", paletteCommands)

  useEffect(() => {
    if (!hasPanel) return
    const open = (tool: ShelfTool) => () => showTool((current) => openTool(current, tool))
    const stops = [
      onOpenFileRequest(owner, open("files")),
      ...(tools.includes("git") ? [onGitViewRequest(owner, open("git"))] : []),
      onPreviewOpen(owner, open("browser")),
      onGuestArrival(owner, ({ tool, beside }) =>
        showTool((current) => (beside ? openBeside : openTool)(current, tool)),
      ),
    ]
    return () => stops.forEach((stop) => stop())
  }, [hasPanel, owner, showTool, tools])

  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      const command = terminalCommand(event, { mac: isMac(), hasSelection: false })
      if (command === "toggle-dock") {
        event.preventDefault()
        setTerminalsOpen(!terminalsVisible)
      } else if (command === "new-terminal") {
        event.preventDefault()
        if (terminalsVisible) setNewTerminalRequest((request) => request + 1)
        else setTerminalsOpen(true)
      } else if (
        (command === "next-terminal" || command === "previous-terminal") &&
        event.target instanceof Element &&
        event.target.closest("[data-terminal-dock]") !== null
      ) {
        event.preventDefault()
        dockCommands.current?.cycle(command === "next-terminal" ? 1 : -1)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [active, terminalsVisible, setTerminalsOpen])

  const dock = useRef<HTMLElement>(null)
  const dockColumn = useRef<HTMLDivElement>(null)
  const measure = useCallback(
    (node: HTMLElement) => {
      setChatWidth(maximized ? 0 : node.offsetWidth)
      const width = node.parentElement?.clientWidth ?? 0
      if (width === 0) return
      const beside = Math.max(0, width - node.getBoundingClientRect().width)
      node.style.setProperty("--beside-chat", `${beside}px`)
      setRowWidth(width)
      setMeasuredShared(shared)
      const column = dockColumn.current
      if (dockOpen && dock.current !== null && column !== null) {
        setRailWidth(dock.current.offsetWidth - column.offsetLeft - column.offsetWidth)
        setColumnWidth(column.offsetWidth)
      }
    },
    [shared, dockOpen, maximized],
  )
  const attachChat = useCallback(
    (node: HTMLDivElement | null) => {
      setChat(node)
      if (node !== null) measure(node)
    },
    [measure],
  )
  useEffect(() => {
    const row = chat?.parentElement
    if (chat === null || row === null || row === undefined) return
    const observer = new ResizeObserver(() => measure(chat))
    observer.observe(chat)
    observer.observe(row)
    return () => observer.disconnect()
  }, [chat, measure])
  const chatShown = chatWidth === null || chatWidth > 0
  const [dockWidth, setDockWidth] = useStoredWidth("humanity.panelWidth")
  const dockRow = useRef<HTMLDivElement>(null)
  const animatedRailShown = useRef(railShown)
  useLayoutEffect(() => {
    if (animatedRailShown.current === railShown) return
    animatedRailShown.current = railShown
    const row = dockRow.current
    const end = dock.current
    if (row === null || end === null) return
    const running = end.getAnimations()
    const width = end.offsetWidth
    const from = running.length > 0 ? parseFloat(getComputedStyle(end).marginRight) : null
    running.forEach((animation) => animation.cancel())
    const instant =
      end.offsetWidth === 0 || prefersReducedMotion() || (chat !== null && chat.offsetWidth === 0)
    if (railShown && instant) return
    const hidden = -width
    const origin = from ?? (railShown ? hidden : 0)
    const target = railShown ? 0 : hidden
    row.style.overflow = "hidden"
    const animation = end.animate(
      [{ marginRight: `${origin}px` }, { marginRight: `${target}px` }],
      {
        duration: instant ? 0 : (SHELF_SLIDE_MS * Math.abs(target - origin)) / width,
        easing: EASE_OUT,
        fill: "forwards",
      },
    )
    animation.onfinish = () => {
      row.style.overflow = ""
      if (railShown) animation.cancel()
      else setShelfClosing(false)
    }
  }, [railShown, chat])
  const wasMaximized = useRef(maximized)
  useLayoutEffect(() => {
    if (wasMaximized.current === maximized) return
    wasMaximized.current = maximized
    if (!dockOpen || prefersReducedMotion()) return
    dockColumn.current?.animate({ opacity: [0.3, 1] }, { duration: BASE_MS, easing: EASE_OUT })
  }, [maximized, dockOpen])
  const besideChat = chatWidth === null ? 0 : (rowWidth ?? chatWidth) - chatWidth
  const covers = !maximized && rowWidth !== undefined && rowWidth < BESIDE_MIN_WIDTH
  const headerEnds = useAppHeaderEnds()
  const paneEnd = Math.max(0, headerEnds.end - railWidth)
  const fitsTitlebar =
    maximized || columnWidth === undefined || columnWidth - paneEnd >= TITLEBAR_TOOLS_WIDTH
  const fullHeight = dockOpen && !covers && fitsTitlebar
  const dockMinWidth = Math.max(DOCK_MIN_WIDTH, railWidth + paneEnd + TITLEBAR_TOOLS_WIDTH)
  useAppHeaderInsets(besideChat, fullHeight ? besideChat : 0)
  const terminalSize = terminalHeight ?? DOCK_DEFAULT_HEIGHT

  const terminalHandle = (className: string, room: () => number) => (
    <ResizeHandle
      edge="top"
      label="Resize the terminal"
      value={terminalHeight ?? undefined}
      min={DOCK_MIN_HEIGHT}
      max={() => room() - ABOVE_MIN_HEIGHT}
      measure={() => terminalArea.current?.offsetHeight ?? DOCK_MIN_HEIGHT}
      onResize={setTerminalHeight}
      onReset={() => setTerminalHeight(null)}
      className={className}
    />
  )
  const terminalDock = terminals !== undefined && terminalShown && (
    <Suspense fallback={null}>
      <TerminalDock
        key={terminalOwnerKey(terminals.owner)}
        owner={terminals.owner}
        unavailable={terminals.unavailable}
        files={terminals.files}
        place={place}
        onMove={narrow ? undefined : moveTerminals}
        commandsRef={dockCommands}
        newTerminalRequest={newTerminalRequest}
        historyOpen={historyOpen}
        onHistoryOpenChange={setHistoryOpen}
        showRequest={showRequest}
        onHide={() => setTerminalsOpen(false)}
      />
    </Suspense>
  )

  return (
    <PaneOwner value={terminals === undefined ? undefined : owner}>
      <div className="@container/frame flex min-h-0 flex-1 flex-col">
        {terminals !== undefined && <TerminalPaletteCommands owner={terminals.owner} />}
        {header(
          <LayoutButtons
            terminalsOwner={terminals?.owner}
            terminalsOpen={terminalsVisible}
            railShown={railShown}
            onToggleTerminals={toggleTerminals}
            onToggleRail={hasRail ? toggleRail : undefined}
          />,
        )}
        <div
          ref={dockRow}
          className={cn(
            "relative flex min-h-0 flex-1",
            dockOpen && !maximized && "@max-[768px]/frame:pr-16",
          )}
        >
          <div
            ref={attachChat}
            className={cn(
              "flex min-w-0 flex-1 flex-col",
              !dockOpen && "[--under-tools:var(--beside-chat)]",
              maximized && "hidden",
            )}
          >
            <div
              className={cn(
                "flex min-w-0 flex-1 flex-col",
                shelfMounted && !fullHeight ? "min-h-72" : "min-h-0",
              )}
            >
              {children}
            </div>
            {terminalShown && place === "bottom" && (
              <div
                ref={terminalArea}
                className={cn(
                  "panel relative border-t",
                  FROM_BELOW,
                  !fullHeight && "w-[calc(100%+var(--beside-chat,0px))]",
                )}
                style={{
                  height: terminalSize,
                  minHeight: DOCK_MIN_HEIGHT,
                  maxHeight: `calc(100% - ${ABOVE_MIN_HEIGHT}px)`,
                }}
              >
                {terminalHandle("inset-x-0 -top-1", () => roomAbove(chat))}
                {terminalDock}
              </div>
            )}
          </div>
          {(hasPanel || dockMounted) && (
            <aside
              ref={dock}
              aria-label="Tools"
              className={
                !dockMounted
                  ? "contents"
                  : cn(
                      "relative flex min-h-0",
                      !dockOpen
                        ? "pointer-events-none shrink-0 self-start"
                        : maximized
                          ? "min-w-0 flex-1"
                          : cn(
                              "w-(--dock-width) max-w-[calc(100%-28rem)] min-w-[max(20rem,min(var(--dock-min-width),100%-28rem))] shrink-0",
                              "@max-[768px]/frame:absolute @max-[768px]/frame:top-12 @max-[768px]/frame:right-0 @max-[768px]/frame:bottom-(--over-terminal) @max-[768px]/frame:z-30 @max-[768px]/frame:w-[min(calc(100%-1rem),28rem)] @max-[768px]/frame:max-w-none @max-[768px]/frame:min-w-0 @max-[768px]/frame:bg-background @max-[768px]/frame:shadow-lg",
                            ),
                    )
              }
              style={
                dockOpen && !maximized
                  ? ({
                      "--dock-width":
                        dockWidth !== null
                          ? `${dockWidth}px`
                          : widePanel
                            ? DOCK_WIDE_WIDTH
                            : DOCK_WIDTH,
                      "--dock-min-width": `${dockMinWidth}px`,
                      "--over-terminal":
                        terminalShown && place === "bottom"
                          ? `max(${DOCK_MIN_HEIGHT}px, min(${terminalSize}px, 100% - ${ABOVE_MIN_HEIGHT}px))`
                          : "0px",
                    } as CSSProperties)
                  : undefined
              }
            >
              {dockOpen && chatShown && !maximized && (
                <div className="@max-[768px]/frame:hidden">
                  <ResizeHandle
                    edge="start"
                    label="Resize the tools"
                    value={dockWidth ?? undefined}
                    min={dockMinWidth}
                    max={() => (rowWidth ?? 0) - CHAT_MIN_WIDTH}
                    measure={() => dock.current?.offsetWidth ?? dockMinWidth}
                    onResize={setDockWidth}
                    onReset={() => setDockWidth(null)}
                    className="top-12"
                  />
                </div>
              )}
              <div
                ref={dockColumn}
                className={
                  dockOpen
                    ? cn(
                        "panel flex min-h-0 min-w-0 flex-1 flex-col",
                        !maximized && "border-l",
                        fullHeight
                          ? "relative [--pane-drag:drag] [--pane-height:3rem] after:pointer-events-none after:absolute after:top-12 after:right-0 after:bottom-0 after:w-px after:bg-(--frame)"
                          : cn("border-t border-r", !covers && "mt-12"),
                      )
                    : "contents"
                }
                style={
                  fullHeight
                    ? ({
                        "--pane-start": maximized ? `${headerEnds.start}px` : "0px",
                        "--pane-end": `${paneEnd}px`,
                      } as CSSProperties)
                    : undefined
                }
              >
                {hasPanel && (
                  <div
                    inert={!panelOpen || !railShown}
                    aria-hidden={panelOpen ? undefined : true}
                    className={
                      panelOpen
                        ? cn("relative flex min-h-0 min-w-0 flex-1 flex-col", FROM_RIGHT)
                        : RETAINED_PANEL
                    }
                  >
                    <WidePanel.Provider value={panelOpen ? setWidePanel : ignoreWidePanel}>
                      {panel({
                        tool: shelf.tool,
                        split: shelf.split,
                        visible: panelOpen,
                        onClose: (tool) => changeShelf((current) => closeTool(current, tool)),
                        onLeave: narrow
                          ? () => changeShelf((current) => ({ ...current, open: false }))
                          : undefined,
                      })}
                    </WidePanel.Provider>
                  </div>
                )}
                {terminalInDock && (
                  <div
                    ref={terminalArea}
                    className={cn(
                      "relative",
                      panelOpen ? FROM_BELOW : FROM_RIGHT,
                      panelOpen
                        ? "shrink-0 border-t border-(--frame) [--pane-drag:initial] [--pane-end:0px] [--pane-height:initial] [--pane-start:0px]"
                        : "min-h-0 flex-1",
                    )}
                    style={
                      panelOpen
                        ? {
                            height: terminalSize,
                            minHeight: DOCK_MIN_HEIGHT,
                            maxHeight: `calc(100% - ${ABOVE_MIN_HEIGHT}px)`,
                          }
                        : undefined
                    }
                  >
                    {panelOpen &&
                      terminalHandle(
                        "inset-x-0 -top-1",
                        () => dockColumn.current?.offsetHeight ?? 0,
                      )}
                    {terminalDock}
                  </div>
                )}
              </div>
              {shelfMounted && (
                <div
                  data-tool-rail
                  inert={!railShown}
                  role="group"
                  aria-label="Choose a tool"
                  className={cn(
                    "tray pointer-events-auto mt-12 mr-3.5 flex shrink-0 flex-col gap-1 self-start border p-2 smooth-20",
                    dockOpen && "ml-2",
                    dockOpen && !maximized && "@max-[768px]/frame:mt-0",
                  )}
                >
                  {rail?.(
                    shelf,
                    (tool) => changeShelf((current) => toggleTool(current, tool)),
                    (tool) => changeShelf((current) => openBeside(current, tool)),
                  )}
                  {terminals !== undefined && (
                    <TerminalButton
                      owner={terminals.owner}
                      shown={terminalShown}
                      onToggle={toggleTerminals}
                    />
                  )}
                  {dockOpen && (
                    <MaximizeButton
                      maximized={maximized}
                      onToggle={() =>
                        changeShelf((current) => ({ ...current, maximized: !maximized }))
                      }
                    />
                  )}
                </div>
              )}
            </aside>
          )}
        </div>
      </div>
    </PaneOwner>
  )
}

function TerminalPaletteCommands({ owner }: { readonly owner: TerminalOwner }) {
  const result = useAtomValue(terminalsAtom(JSON.stringify(owner)))
  const commands = useMemo((): ReadonlyArray<PaletteCommand> => {
    const terminals = AsyncResult.isSuccess(result) ? result.value : []
    if (terminals.length === 0) return []
    return [
      {
        id: "terminal.goto",
        title: "Go to a terminal",
        group: "Terminal",
        keywords: ["tab", "shell", "switch"],
        page: {
          title: "Go to a terminal",
          placeholder: "Search the terminals…",
          items: terminals.map((terminal): PaletteCommand => ({
            id: `terminal.goto.${terminal.ordinal}`,
            title: terminalLabel(terminal),
            group: "Terminals",
            keywords: [terminal.shellName, terminal.cwd],
            detail:
              terminal.busy === true
                ? "Running a command"
                : terminal.opener === "agent"
                  ? "Opened by the agent"
                  : terminal.cwd,
            run: () => showTerminal(terminalOwnerKey(owner), terminal.id),
          })),
        },
      },
    ]
  }, [owner, result])
  usePaletteCommands("terminals", commands)
  return null
}

const useBusyTerminals = (owner: TerminalOwner) => {
  const result = useAtomValue(terminalsAtom(JSON.stringify(owner)))
  return AsyncResult.isSuccess(result)
    ? result.value.filter((terminal) => terminal.busy === true).length
    : 0
}

const busyLabel = (busy: number) =>
  busy === 1 ? "a command is running" : `${busy} commands running`

function BusyDot({ owner }: { readonly owner: TerminalOwner }) {
  if (useBusyTerminals(owner) === 0) return null
  return (
    <span
      aria-hidden="true"
      className="absolute top-0.5 right-0.5 size-2 rounded-full bg-success ring-2 ring-(--tray,var(--background))"
    />
  )
}

function TerminalButton({
  owner,
  shown,
  onToggle,
}: {
  readonly owner: TerminalOwner
  readonly shown: boolean
  readonly onToggle: () => void
}) {
  const busy = useBusyTerminals(owner)
  return (
    <RailButton
      label={busy === 0 ? "Terminal" : `Terminal, ${busyLabel(busy)}`}
      active={shown}
      onClick={onToggle}
      tooltip={`Terminal (${controlShortcut("Ctrl+`")})`}
    >
      <SquareTerminal />
      <BusyDot owner={owner} />
    </RailButton>
  )
}

function LayoutButtons({
  terminalsOwner,
  terminalsOpen,
  railShown,
  onToggleTerminals,
  onToggleRail,
}: {
  readonly terminalsOwner: TerminalOwner | undefined
  readonly terminalsOpen: boolean
  readonly railShown: boolean
  readonly onToggleTerminals: () => void
  readonly onToggleRail: (() => void) | undefined
}) {
  const shared = useSharesWindow()
  if (onToggleRail === undefined) {
    if (terminalsOwner === undefined) return null
    return (
      <IconButton
        variant="ghost"
        size="icon-sm"
        label="Terminal"
        aria-pressed={terminalsOpen}
        onClick={onToggleTerminals}
        className={cn("relative", !terminalsOpen && "text-muted-foreground")}
        tooltip={`${terminalsOpen ? "Hide" : "Show"} the terminal (${controlShortcut("Ctrl+`")})`}
        side="bottom"
      >
        <SquareTerminal />
        <BusyDot owner={terminalsOwner} />
      </IconButton>
    )
  }
  return (
    <IconButton
      variant="ghost"
      size="icon-sm"
      label="Tools"
      aria-pressed={railShown}
      onClick={onToggleRail}
      className={cn(
        "relative",
        !shared && "mr-[max(0px,calc(0.8125rem-var(--titlebar-controls)))]",
        !railShown && "text-muted-foreground",
      )}
      tooltip={`${railShown ? "Hide" : "Show"} the tools`}
      side="bottom"
    >
      <PanelRight />
      {!railShown && terminalsOwner !== undefined && <BusyDot owner={terminalsOwner} />}
    </IconButton>
  )
}

function MaximizeButton({
  maximized,
  onToggle,
}: {
  readonly maximized: boolean
  readonly onToggle: () => void
}) {
  return (
    <IconButton
      variant="ghost"
      size="icon"
      label={maximized ? "Restore the tools" : "Maximize the tools"}
      aria-pressed={maximized}
      onClick={onToggle}
      className="h-7 text-muted-foreground smooth-11! [&_svg]:size-4"
      tooltip={maximized ? "Restore the tools beside the chat" : "Maximize the tools"}
      side="left"
    >
      {maximized ? <Minimize2 /> : <Maximize2 />}
    </IconButton>
  )
}
