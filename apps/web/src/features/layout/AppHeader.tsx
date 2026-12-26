import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
} from "react"
import { createPortal } from "react-dom"
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar"

const HeaderSlot = createContext<HTMLElement | null>(null)
const HeaderInsetEnd = createContext<(pixels: number) => void>(() => undefined)
const CountInnerHosts = createContext<((step: 1 | -1) => void) | undefined>(undefined)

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
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [insetEnd, setInsetEnd] = useState(0)
  const [innerHosts, setInnerHosts] = useState(0)
  const { isFloating } = useSidebar()
  const count = useCallback((step: 1 | -1) => setInnerHosts((hosts) => hosts + step), [])
  const countInOuter = useContext(CountInnerHosts)
  useLayoutEffect(() => {
    if (countInOuter === undefined) return
    countInOuter(1)
    return () => countInOuter(-1)
  }, [countInOuter])
  return (
    <HeaderSlot.Provider value={slot}>
      <CountInnerHosts.Provider value={count}>
        <HeaderInsetEnd.Provider value={setInsetEnd}>{children}</HeaderInsetEnd.Provider>
      </CountInnerHosts.Provider>
      {innerHosts === 0 && (
        <header className="pointer-events-none absolute inset-x-0 top-0 z-20">
          <div aria-hidden="true" className="absolute inset-x-0 top-0 h-12 bg-background" />
          <div
            aria-hidden="true"
            className="absolute top-12 left-0 h-4 bg-linear-to-b from-background to-transparent"
            style={{ right: insetEnd }}
          />
          <div
            className="titlebar pointer-events-auto relative flex h-12 items-center gap-2 px-3"
            style={last ? { paddingRight: "calc(var(--titlebar-controls) + 0.75rem)" } : undefined}
          >
            {first && isFloating && <SidebarTrigger />}
            <div ref={setSlot} className="flex min-w-0 flex-1 items-center gap-2" />
            {end}
          </div>
        </header>
      )}
    </HeaderSlot.Provider>
  )
}

export function useAppHeaderInsetEnd(pixels: number) {
  const setInsetEnd = useContext(HeaderInsetEnd)
  useLayoutEffect(() => {
    setInsetEnd(pixels)
    return () => setInsetEnd(0)
  }, [pixels, setInsetEnd])
}

export function AppHeader({
  children,
  actions,
}: {
  readonly children: ReactNode
  readonly actions?: ReactNode
}) {
  const slot = useContext(HeaderSlot)
  if (slot === null) return null
  return createPortal(
    <>
      <div className="min-w-0 flex-1">{children}</div>
      {actions !== undefined && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </>,
    slot,
  )
}
