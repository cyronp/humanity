import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from "react"
import { createPortal } from "react-dom"
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar"

const HeaderSlot = createContext<HTMLElement | null>(null)
const HeaderInsetEnd = createContext<(pixels: number) => void>(() => undefined)

export function AppHeaderHost({ children }: { readonly children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [insetEnd, setInsetEnd] = useState(0)
  const { state, isFloating } = useSidebar()
  return (
    <HeaderSlot.Provider value={slot}>
      <HeaderInsetEnd.Provider value={setInsetEnd}>{children}</HeaderInsetEnd.Provider>
      <header
        className="pointer-events-none absolute top-0 left-0 z-20"
        style={{ right: insetEnd }}
      >
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-12 bg-background" />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-12 h-4 bg-linear-to-b from-background to-transparent"
        />
        <div
          className="titlebar @container/header pointer-events-auto relative flex h-12 items-center gap-2 px-3"
          style={{
            paddingRight: `calc(max(0px, var(--titlebar-controls) - ${insetEnd}px) + 0.75rem)`,
          }}
        >
          {(state === "collapsed" || isFloating) && <SidebarTrigger />}
          <div ref={setSlot} className="flex min-w-0 flex-1 items-center gap-2" />
        </div>
      </header>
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
