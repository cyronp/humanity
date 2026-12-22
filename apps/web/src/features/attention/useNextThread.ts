import { useAtomValue } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { useNavigate, useParams } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useMemo } from "react"
import { allSessionsAtom } from "@/features/session/atoms"
import { nextThreadNeedingYou, threadsNeedingYou } from "./nextThread.ts"

export interface NextThread {
  readonly waiting: ReadonlyArray<Session>
  readonly elsewhere: number
  readonly next: Session | undefined
  readonly jump: () => void
}

export const useNextThread = (): NextThread => {
  const sessions = useAtomValue(allSessionsAtom)
  const navigate = useNavigate()
  const { sessionId } = useParams({ strict: false })
  const { waiting, next } = useMemo(() => {
    const all = AsyncResult.isSuccess(sessions) ? sessions.value : []
    return { waiting: threadsNeedingYou(all), next: nextThreadNeedingYou(all, sessionId) }
  }, [sessions, sessionId])

  const jump = useCallback(() => {
    if (next === undefined) return
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: next.projectId, sessionId: next.id },
    })
  }, [navigate, next])

  return {
    waiting,
    elsewhere: waiting.filter((session) => session.id !== sessionId).length,
    next,
    jump,
  }
}
