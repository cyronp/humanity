import { createContext, useContext } from "react"

export const PaneOwner = createContext<string | undefined>(undefined)

export const usePaneOwner = (): string | undefined => useContext(PaneOwner)

export const SharedWindow = createContext(false)

export const AtWindowCorner = createContext(true)

export const useSharesWindow = (): boolean => useContext(SharedWindow)

/** Where a page puts its tools while the app's own panel stands between it and the window's edge. */
export interface OuterEdge {
  readonly rail: HTMLElement | null
  readonly corner: HTMLElement | null
}

export const OuterEdge = createContext<OuterEdge | undefined>(undefined)

export const CLEAR_OF_CONTROLS =
  "calc(var(--titlebar-controls) + max(0.25rem, 0.75rem - var(--titlebar-controls)))"
