import { createContext, useContext } from "react"

export const ActivePane = createContext(true)

export const useIsActivePane = (): boolean => useContext(ActivePane)
