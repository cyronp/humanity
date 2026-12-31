import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react"
import { createPortal } from "react-dom"
import { cn } from "cn"
import { PanelLeft } from "lucide-react"
import { IconButton } from "@/components/IconButton"
import { useSidebar } from "@/components/ui/sidebar"
import { shortcutLabel } from "@/lib/shortcuts"
import { AtWindowCorner } from "./pane.ts"

const CLEAR_OF_CONTROLS =
  "calc(var(--titlebar-controls) + max(0.25rem, 0.75rem - var(--titlebar-controls)))"

interface HeaderInsets {
  readonly beside: number
  readonly covered: number
}

const NO_INSETS: HeaderInsets = { beside: 0, covered: 0 }

interface HeaderEnds {
  readonly start: number
  readonly end: number
}

const HeaderSlots = createContext<{
  readonly main: HTMLElement | null
  readonly actions: HTMLElement | null
}>({ main: null, actions: null })
const HeaderInsetsSetter = createContext<(insets: HeaderInsets) => void>(() => undefined)
const HeaderEndsContext = createContext<HeaderEnds>({ start: 0, end: 0 })
const CountInnerHosts = createContext<((step: 1 | -1) => void) | undefined>(undefined)

const useWidthOf = () => {
  const [node, setNode] = useState<HTMLElement | null>(null)
  const [width, setWidth] = useState(0)
  const attach = useCallback((next: HTMLElement | null) => {
    setNode(next)
    setWidth(next?.offsetWidth ?? 0)
  }, [])
  useLayoutEffect(() => {
    if (node === null) return
    const observer = new ResizeObserver(() => setWidth(node.offsetWidth))
    observer.observe(node, { box: "border-box" })
    return () => observer.disconnect()
  }, [node])
  return [attach, width] as const
}

export function AppHeaderHost({
  first = true,
  last = true,
  end,
  children,
}: {
  readonly first?: boolean
  readonly last?: boolean
  readonly end?: ReactNode
  readonly children: ReactNode
}) {
  const [main, setMain] = useState<HTMLElement | null>(null)
  const [actions, setActions] = useState<HTMLElement | null>(null)
  const slots = useMemo(() => ({ main, actions }), [main, actions])
  const [{ beside, covered }, setInsets] = useState(NO_INSETS)
  const [attachStart, startWidth] = useWidthOf()
  const [attachEnd, endWidth] = useWidthOf()
  const ends = useMemo(() => ({ start: startWidth, end: endWidth }), [startWidth, endWidth])
  const atCorner = useContext(AtWindowCorner) && last
  const [innerHosts, setInnerHosts] = useState(0)
  const count = useCallback((step: 1 | -1) => setInnerHosts((hosts) => hosts + step), [])
  const countInOuter = useContext(CountInnerHosts)
  useLayoutEffect(() => {
    if (countInOuter === undefined) return
    countInOuter(1)
    return () => countInOuter(-1)
  }, [countInOuter])
  return (
    <HeaderSlots.Provider value={slots}>
      <CountInnerHosts.Provider value={count}>
        <HeaderEndsContext.Provider value={ends}>
          <HeaderInsetsSetter.Provider value={setInsets}>{children}</HeaderInsetsSetter.Provider>
        </HeaderEndsContext.Provider>
      </CountInnerHosts.Provider>
      {innerHosts === 0 && (
        <header className="pointer-events-none absolute inset-x-0 top-0 z-20">
          <div
            aria-hidden="true"
            className="absolute top-0 left-0 h-12 bg-background"
            style={{ right: covered }}
          />
          <div
            aria-hidden="true"
            className="absolute top-12 left-0 h-4 bg-linear-to-b from-background to-transparent"
            style={{ right: beside }}
          />
          <div
            className="titlebar pointer-events-auto relative flex h-12 items-center overflow-hidden"
            style={{ marginRight: covered, paddingLeft: startWidth }}
          >
            <div
              ref={setMain}
              className={cn("flex min-w-0 flex-1 items-center pr-3", !first && "pl-3")}
              style={covered > 0 ? undefined : { paddingRight: `calc(${endWidth}px + 0.5rem)` }}
            />
          </div>
          {first && (
            <div
              ref={attachStart}
              className="pointer-events-auto absolute top-0 left-0 flex h-12 items-center pr-2 pl-3 [app-region:no-drag]"
            >
              <ThreadsToggle />
            </div>
          )}
          <div
            ref={attachEnd}
            className="pointer-events-auto absolute top-0 right-0 flex h-12 items-center gap-2 [app-region:no-drag]"
            style={{ paddingRight: atCorner ? CLEAR_OF_CONTROLS : "0.75rem" }}
          >
            <div ref={setActions} className="flex items-center gap-2 empty:hidden" />
            {end}
          </div>
        </header>
      )}
    </HeaderSlots.Provider>
  )
}

function ThreadsToggle() {
  const { open, isFloating, toggleSidebar } = useSidebar()
  const label = open && !isFloating ? "Hide threads" : "Show threads"
  return (
    <IconButton
      variant="ghost"
      size="icon-sm"
      side="bottom"
      label={label}
      tooltip={`${label} (${shortcutLabel("sidebar.toggle")})`}
      className="text-muted-foreground"
      onClick={toggleSidebar}
    >
      <PanelLeft />
    </IconButton>
  )
}

export function useAppHeaderInsets(beside: number, covered: number) {
  const setInsets = useContext(HeaderInsetsSetter)
  useLayoutEffect(() => {
    setInsets({ beside, covered })
    return () => setInsets(NO_INSETS)
  }, [beside, covered, setInsets])
}

export const useAppHeaderEnds = (): HeaderEnds => useContext(HeaderEndsContext)

export function AppHeader({
  children,
  actions,
}: {
  readonly children: ReactNode
  readonly actions?: ReactNode
}) {
  const slots = useContext(HeaderSlots)
  return (
    <>
      {slots.main !== null &&
        createPortal(<div className="min-w-0 flex-1">{children}</div>, slots.main)}
      {slots.actions !== null && actions !== undefined && createPortal(actions, slots.actions)}
    </>
  )
}
