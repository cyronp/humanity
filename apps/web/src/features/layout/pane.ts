import { createContext, useContext } from "react"

export const PaneOwner = createContext<string | undefined>(undefined)

export const usePaneOwner = (): string | undefined => useContext(PaneOwner)
