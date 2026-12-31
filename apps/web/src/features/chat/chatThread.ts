import type { Session } from "@humanity/contracts"
import { createContext, useContext } from "react"

export const ChatThread = createContext<Session | null>(null)

export const useChatThread = (): Session | null => useContext(ChatThread)

export const OwnWords = createContext(false)

export const StillWriting = createContext(false)
