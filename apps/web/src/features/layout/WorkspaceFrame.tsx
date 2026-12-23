import { useAtomValue } from "@effect/atom-react"
import {
  DEFAULT_BROWSER_PREFERENCES,
  terminalLabel,
  type TerminalOwner,
  terminalOwnerKey,
} from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { Maximize2, Minimize2, PanelBottom, PanelRight } from "lucide-react"
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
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
import { useAppHeaderInsetEnd } from "@/features/layout/AppHeader"
import { WidePanel } from "@/features/layout/panelWidth"
import { RAIL_WIDTH } from "@/features/session/panel/SessionPanel"
import { onGitViewRequest } from "@/features/session/panel/gitViewRequest"
import {
  readStoredShelf,
  SHELF_LABELS,
  SHELF_TOOLS,
  type ShelfState,
  type ShelfTool,
  storeShelf,
  openBeside,
  openTool,
  toggleTool,
} from "@/features/session/panel/shelf"
import {
  CHAT_MIN_HEIGHT,
  DOCK_HEIGHT_KEY,
  DOCK_MIN_HEIGHT,
  DOCK_OPEN_KEY,
  RAIL_SHOWN_KEY,
  useStoredFlag,
} from "@/features/terminal/dock"
import { terminalsAtom } from "@/features/terminal/atoms"
import { terminalCommand } from "@/features/terminal/keys"
import { controlShortcut, isMac } from "@/lib/shortcuts"
import {
  onOpenTerminalDock,
  onShowTerminal,
  type ShowTerminalRequest,
  showTerminal,
} from "@/features/terminal/showTerminal"
import { type DockCommands, TerminalDock } from "@/features/terminal/TerminalDock"
import { prefersReducedMotion } from "@/lib/motion"
import { useStoredWidth } from "@/lib/resize"
import { IconButton } from "@/components/IconButton"
import { useSidebarYields } from "@/components/ui/sidebar"

const SHELF_KEYWORDS: Readonly<Record<ShelfTool, ReadonlyArray<string>>> = {
  files: ["editor", "tree", "explorer"],
  git: ["commit", "push", "pull request", "changes", "diff", "commits", "checks", "merge"],
  browser: ["preview", "localhost", "web", "page"],
  notes: ["scratchpad", "todo", "memo"],
}

const PANEL_MIN_WIDTH = 320
const CHAT_MIN_WIDTH = 560
const CHAT_MIN_WIDTH_BESIDE_WIDE = 440
const SHELF_SLIDE_MS = 120

export interface PanelProps {
  readonly tool: ShelfTool
  readonly split: ShelfTool | undefined
  readonly visible: boolean
}

const RETAINED_PANEL =
  "pointer-events-none fixed top-0 left-[-200vw] flex h-dvh w-[min(55vw,60rem)] flex-col"

const ignoreWidePanel = () => undefined

export function WorkspaceFrame({
  terminals,
  header,
  rail,
  panel,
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
        footer: ReactNode,
      ) => ReactNode)
    | undefined
  readonly panel?: ((props: PanelProps) => ReactNode) | undefined
  readonly children: ReactNode
}) {
  const [shelf, setShelfState] = useState<ShelfState>(() =>
    readStoredShelf(window.matchMedia("(min-width: 1024px)").matches),
  )
  const setShelf = (next: ShelfState) => {
    setShelfState(next)
    storeShelf(next)
  }
  const [storedRailShown, setRailShown] = useStoredFlag(RAIL_SHOWN_KEY, true)
  const railShown = storedRailShown && rail !== undefined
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
  const panelOpen = shelf.open && shelfMounted && panel !== undefined
  const maximized = panelOpen && shelf.maximized === true
  useSidebarYields(panelOpen)
  const [terminalsOpen, setTerminalsOpen] = useStoredFlag(DOCK_OPEN_KEY, false)
  const [terminalHeight, setTerminalHeight] = useStoredWidth(DOCK_HEIGHT_KEY)
  const terminalArea = useRef<HTMLDivElement>(null)
  const dockCommands = useRef<DockCommands | null>(null)
  const [newTerminalRequest, setNewTerminalRequest] = useState(0)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [showRequest, setShowRequest] = useState<ShowTerminalRequest>()

  useEffect(() => onOpenTerminalDock(() => setTerminalsOpen(true)), [setTerminalsOpen])

  useEffect(
    () =>
      onShowTerminal((request) => {
        setTerminalsOpen(true)
        setShowRequest(request)
      }),
    [setTerminalsOpen],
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

  useEffect(
    () =>
      onOpenFileRequest(() => {
        setRailShown(true)
        setShelfState((current) => {
          const next = openTool(current, "files")
          storeShelf(next)
          return next
        })
      }),
    [setRailShown],
  )

  const hasPanel = panel !== undefined
  const hasRail = rail !== undefined
  const hasTerminals = terminals !== undefined
  const paletteCommands = useMemo(
    (): ReadonlyArray<PaletteCommand> => [
      ...(hasTerminals
        ? [
            {
              id: "terminal.toggle",
              title: terminalsOpen ? "Hide the terminals" : "Show the terminals",
              group: "Terminal",
              keywords: ["dock", "shell", "console"],
              run: () => setTerminalsOpen(!terminalsOpen),
            },
            {
              id: "terminal.new",
              title: "New terminal",
              group: "Terminal",
              keywords: ["shell", "tab"],
              run: () => {
                if (terminalsOpen) setNewTerminalRequest((request) => request + 1)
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
              run: () => setRailShown(!railShown),
            },
          ]
        : []),
      ...(hasRail && hasPanel
        ? SHELF_TOOLS.map((tool): PaletteCommand => ({
            id: `shelf.${tool}`,
            title: `Open ${SHELF_LABELS[tool]}`,
            group: "View",
            keywords: ["tool", "shelf", tool, ...SHELF_KEYWORDS[tool]],
            run: () => {
              setRailShown(true)
              setShelfState((current) => {
                const next = openTool(current, tool)
                storeShelf(next)
                return next
              })
            },
          }))
        : []),
      ...(hasRail && hasPanel
        ? SHELF_TOOLS.map((tool): PaletteCommand => ({
            id: `shelf.${tool}.beside`,
            title: `Open ${SHELF_LABELS[tool]} beside`,
            group: "View",
            keywords: ["split", "side by side", "two", tool, ...SHELF_KEYWORDS[tool]],
            run: () => {
              setRailShown(true)
              setShelfState((current) => {
                const next = openBeside(current, tool)
                storeShelf(next)
                return next
              })
            },
          }))
        : []),
      ...(hasRail && hasPanel && shelf.open
        ? [
            {
              id: "shelf.maximize",
              title:
                shelf.maximized === true ? "Restore the tool panel" : "Maximize the tool panel",
              group: "View",
              keywords: ["full", "wide", "zoom", "shelf", "panel"],
              run: () => {
                setRailShown(true)
                setShelfState((current) => {
                  const next = { ...current, maximized: current.maximized !== true }
                  storeShelf(next)
                  return next
                })
              },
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
                Results: ServerResults,
              },
            } satisfies PaletteCommand,
          ]
        : []),
    ],
    [
      hasPanel,
      hasRail,
      hasTerminals,
      railShown,
      setRailShown,
      setTerminalsOpen,
      shelf.maximized,
      shelf.open,
      terminalsOpen,
    ],
  )
  usePaletteCommands("workspace-frame", paletteCommands)
  useEffect(() => {
    if (!hasPanel) return
    return onGitViewRequest(() => {
      setRailShown(true)
      setShelfState((current) => {
        const next = openTool(current, "git")
        storeShelf(next)
        return next
      })
    })
  }, [hasPanel, setRailShown])

  useEffect(() => {
    if (!hasPanel) return
    return onPreviewOpen(() => {
      setRailShown(true)
      setShelfState((current) => {
        const next = openTool(current, "browser")
        storeShelf(next)
        return next
      })
    })
  }, [hasPanel, setRailShown])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const command = terminalCommand(event, { mac: isMac(), hasSelection: false })
      if (command === "toggle-dock") {
        event.preventDefault()
        setTerminalsOpen(!terminalsOpen)
      } else if (command === "new-terminal") {
        event.preventDefault()
        if (terminalsOpen) setNewTerminalRequest((request) => request + 1)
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
  }, [terminalsOpen, setTerminalsOpen])

  const [rowWidth, setRowWidth] = useState(0)
  const attachChat = useCallback((node: HTMLDivElement | null) => {
    setChat(node)
    if (node === null) return
    setChatWidth(node.offsetWidth)
    setRowWidth(node.parentElement?.clientWidth ?? 0)
  }, [])
  useEffect(() => {
    const row = chat?.parentElement
    if (chat === null || row === null || row === undefined) return
    const observer = new ResizeObserver(() => {
      setChatWidth(chat.offsetWidth)
      setRowWidth(row.clientWidth)
    })
    observer.observe(chat)
    observer.observe(row)
    return () => observer.disconnect()
  }, [chat])
  const chatShown = chatWidth === null || chatWidth > 0
  const [panelWidth, setPanelWidth] = useStoredWidth("humanity.panelWidth")
  const panelElement = useRef<HTMLElement>(null)
  const shelfRow = useRef<HTMLDivElement>(null)
  const shelfEnd = useRef<HTMLDivElement>(null)
  const animatedRailShown = useRef(railShown)
  useLayoutEffect(() => {
    if (animatedRailShown.current === railShown) return
    animatedRailShown.current = railShown
    const row = shelfRow.current
    const end = shelfEnd.current
    if (row === null || end === null) return
    const running = end.getAnimations()
    const start = (panelElement.current ?? end).getBoundingClientRect().left
    const width = end.getBoundingClientRect().right - start
    const from = running.length > 0 ? parseFloat(getComputedStyle(end).marginRight) : null
    running.forEach((animation) => animation.cancel())
    const instant =
      width <= 0 || prefersReducedMotion() || (chat !== null && chat.offsetWidth === 0)
    if (railShown && instant) return
    const hidden = -width
    const origin = from ?? (railShown ? hidden : 0)
    const target = railShown ? 0 : hidden
    row.style.overflow = "hidden"
    const animation = end.animate(
      [{ marginRight: `${origin}px` }, { marginRight: `${target}px` }],
      {
        duration: instant ? 0 : (SHELF_SLIDE_MS * Math.abs(target - origin)) / width,
        easing: "linear",
        fill: "forwards",
      },
    )
    animation.onfinish = () => {
      row.style.overflow = ""
      if (railShown) animation.cancel()
      else setShelfClosing(false)
    }
  }, [railShown, chat])
  useAppHeaderInsetEnd(
    chatShown && chatWidth !== null ? rowWidth - chatWidth : railShown ? RAIL_WIDTH : 0,
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {terminals !== undefined && <TerminalPaletteCommands owner={terminals.owner} />}
      {header(
        <LayoutButtons
          terminalsOwner={terminals?.owner}
          terminalsOpen={terminalsOpen}
          railShown={railShown}
          onToggleTerminals={() => setTerminalsOpen(!terminalsOpen)}
          onToggleRail={hasRail ? () => setRailShown(!railShown) : undefined}
        />,
      )}
      <div ref={shelfRow} className="relative flex min-h-0 flex-1">
        <div ref={attachChat} className={cn("flex min-w-0 flex-1 flex-col", maximized && "hidden")}>
          {children}
          {terminalsOpen && terminals !== undefined && (
            <div
              ref={terminalArea}
              className={cn("relative shrink-0", terminalHeight === null && "h-[40%]")}
              style={terminalHeight === null ? undefined : { height: terminalHeight }}
            >
              <ResizeHandle
                edge="top"
                label="Resize the terminals"
                value={terminalHeight ?? undefined}
                min={DOCK_MIN_HEIGHT}
                max={() => (chat?.offsetHeight ?? 0) - CHAT_MIN_HEIGHT}
                measure={() => terminalArea.current?.offsetHeight ?? DOCK_MIN_HEIGHT}
                onResize={setTerminalHeight}
                onReset={() => setTerminalHeight(null)}
              />
              <TerminalDock
                key={terminalOwnerKey(terminals.owner)}
                owner={terminals.owner}
                unavailable={terminals.unavailable}
                files={terminals.files}
                commandsRef={dockCommands}
                newTerminalRequest={newTerminalRequest}
                historyOpen={historyOpen}
                onHistoryOpenChange={setHistoryOpen}
                showRequest={showRequest}
                onHide={() => setTerminalsOpen(false)}
              />
            </div>
          )}
        </div>
        {hasPanel && (
          <aside
            ref={panelOpen ? panelElement : undefined}
            inert={!panelOpen || !railShown}
            aria-hidden={panelOpen ? undefined : true}
            className={
              panelOpen
                ? maximized
                  ? cn(
                      "relative flex min-h-0 min-w-0 flex-1 flex-col border-l",
                      !chatShown && "pt-12",
                    )
                  : cn(
                      "relative flex min-h-0 min-w-0 flex-1 flex-col border-l md:min-w-80 md:flex-none",
                      "max-md:absolute max-md:top-12 max-md:right-12 max-md:bottom-0 max-md:z-30 max-md:w-[min(calc(100%-3rem),26rem)] max-md:rounded-tl-lg max-md:border-t max-md:bg-background max-md:shadow-lg",
                      widePanel ? "md:max-w-[calc(100%-30.5rem)]" : "md:max-w-[calc(100%-38rem)]",
                      panelWidth === null
                        ? widePanel
                          ? "md:w-[55%]"
                          : "md:w-[clamp(22rem,42%,40rem)]"
                        : "md:w-(--panel-width)",
                      !chatShown && "pt-12",
                    )
                : RETAINED_PANEL
            }
            style={
              panelOpen && !maximized && panelWidth !== null
                ? ({ "--panel-width": `${panelWidth}px` } as CSSProperties)
                : undefined
            }
          >
            {panelOpen && chatShown && !maximized && (
              <div className="max-md:hidden">
                <ResizeHandle
                  edge="start"
                  label="Resize the panel"
                  value={panelWidth ?? undefined}
                  min={PANEL_MIN_WIDTH}
                  max={() =>
                    rowWidth -
                    RAIL_WIDTH -
                    (widePanel ? CHAT_MIN_WIDTH_BESIDE_WIDE : CHAT_MIN_WIDTH)
                  }
                  measure={() => panelElement.current?.offsetWidth ?? PANEL_MIN_WIDTH}
                  onResize={setPanelWidth}
                  onReset={() => setPanelWidth(null)}
                />
              </div>
            )}
            <WidePanel.Provider value={panelOpen ? setWidePanel : ignoreWidePanel}>
              {panel({ tool: shelf.tool, split: shelf.split, visible: panelOpen })}
            </WidePanel.Provider>
          </aside>
        )}
        {shelfMounted && (
          <div ref={shelfEnd} data-tool-rail className="flex min-h-0 shrink-0" inert={!railShown}>
            {rail?.(
              shelf,
              (tool) => setShelf(toggleTool(shelf, tool)),
              (tool) => setShelf(openBeside(shelf, tool)),
              panelOpen ? (
                <MaximizeButton
                  maximized={maximized}
                  onToggle={() => setShelf({ ...shelf, maximized: !maximized })}
                />
              ) : null,
            )}
          </div>
        )}
      </div>
    </div>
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
            run: () => showTerminal(terminal.id),
          })),
        },
      },
    ]
  }, [result])
  usePaletteCommands("terminals", commands)
  return null
}

function BusyBadge({ owner }: { readonly owner: TerminalOwner }) {
  const result = useAtomValue(terminalsAtom(JSON.stringify(owner)))
  const busy = AsyncResult.isSuccess(result)
    ? result.value.filter((terminal) => terminal.busy === true).length
    : 0
  if (busy === 0) return null
  return (
    <span
      aria-label={busy === 1 ? "A command runs" : `${busy} commands run`}
      className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-foreground px-0.5 text-2xs leading-none font-medium text-background tabular-nums"
    >
      {busy}
    </span>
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
  return (
    <div className="flex items-center gap-0.5">
      <IconButton
        variant="ghost"
        size="icon-sm"
        label="Terminal"
        aria-pressed={terminalsOpen}
        onClick={onToggleTerminals}
        className={cn("relative", !terminalsOpen && "text-muted-foreground")}
        tooltip={
          <>{`${terminalsOpen ? "Hide" : "Show"} the terminal (${controlShortcut("Ctrl+`")})`}</>
        }
        side="bottom"
      >
        <PanelBottom />
        {terminalsOwner !== undefined && <BusyBadge owner={terminalsOwner} />}
      </IconButton>
      {onToggleRail !== undefined && (
        <IconButton
          variant="ghost"
          size="icon-sm"
          label="Tools"
          aria-pressed={railShown}
          onClick={onToggleRail}
          className={cn(!railShown && "text-muted-foreground")}
          tooltip={`${railShown ? "Hide" : "Show"} the tools`}
          side="bottom"
        >
          <PanelRight />
        </IconButton>
      )}
    </div>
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
      className="text-muted-foreground [&_svg]:size-4"
      tooltip={maximized ? "Restore the tools beside the chat" : "Maximize the tools"}
      side="left"
    >
      {maximized ? <Minimize2 /> : <Maximize2 />}
    </IconButton>
  )
}
