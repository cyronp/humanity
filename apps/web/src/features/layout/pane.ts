import { createContext, useContext } from "react"

export const PaneOwner = createContext<string | undefined>(undefined)

export const usePaneOwner = (): string | undefined => useContext(PaneOwner)

export const SharedWindow = createContext(false)

export const AtWindowCorner = createContext(true)

export const useSharesWindow = (): boolean => useContext(SharedWindow)
