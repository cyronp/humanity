import { createContext, useContext } from "react"
import type { ThreadActivity } from "./activity.ts"

const NOTHING: ThreadActivity = { plan: undefined, tasks: [], calls: [] }

export const ThreadActivityContext = createContext<ThreadActivity>(NOTHING)

export const useThreadActivity = (): ThreadActivity => useContext(ThreadActivityContext)
