import type { Session } from "@humanity/contracts"
import { useNavigate, useRouter } from "@tanstack/react-router"
import { useCallback } from "react"
import { besideAloneSearch, openedBeside, parseThreadSearch, SPLIT_MIN_WINDOW } from "./panes.ts"

const THREAD = "/projects/$projectId/sessions/$sessionId"

type ThreadPlace = Pick<Session, "id" | "projectId">

export const roomForTwo = (): boolean =>
  window.matchMedia(`(min-width: ${SPLIT_MIN_WINDOW}px)`).matches

const useOpenThread = () => {
  const router = useRouter()
  return useCallback(() => {
    const { params, search } = router.state.matches.at(-1) ?? {}
    return params !== undefined && "sessionId" in params
      ? { params, search: parseThreadSearch(search ?? {}) }
      : undefined
  }, [router])
}

export const useOpenBeside = () => {
  const navigate = useNavigate()
  const openThread = useOpenThread()
  return useCallback(
    (thread: ThreadPlace, message?: string) => {
      const open = openThread()
      if (thread.id === open?.params.sessionId || thread.id === open?.search.beside) return
      void navigate(
        open === undefined || !roomForTwo()
          ? {
              to: THREAD,
              params: { projectId: thread.projectId, sessionId: thread.id },
              search: { message },
            }
          : {
              to: THREAD,
              params: open.params,
              search: openedBeside(open.search, thread.id, message),
            },
      )
    },
    [navigate, openThread],
  )
}

export const useLeaveThreads = () => {
  const navigate = useNavigate()
  const openThread = useOpenThread()
  return useCallback(
    (gone: ReadonlyArray<string>, sessions: ReadonlyArray<ThreadPlace>) => {
      const open = openThread()
      if (open === undefined || !gone.includes(open.params.sessionId)) return
      const beside = sessions.find(({ id }) => id === open.search.beside && !gone.includes(id))
      void navigate(
        beside === undefined
          ? { to: "/" }
          : {
              to: THREAD,
              params: { projectId: beside.projectId, sessionId: beside.id },
              search: besideAloneSearch(open.search),
              replace: true,
            },
      )
    },
    [navigate, openThread],
  )
}
