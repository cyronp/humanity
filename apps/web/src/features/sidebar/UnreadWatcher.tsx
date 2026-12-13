import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { SessionId } from "@humanity/contracts"
import { useParams } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useState } from "react"
import { allSessionsAtom, setUnreadAtom } from "@/features/session/atoms"
import { isKeptUnread, isLooking, releaseUnread } from "./unread.ts"

export function UnreadWatcher() {
  const sessions = useAtomValue(allSessionsAtom)
  const { sessionId } = useParams({ strict: false })
  const setUnread = useAtomSet(setUnreadAtom)
  const [attention, setAttention] = useState(0)

  useEffect(() => {
    const update = () => setAttention((count) => count + 1)
    const windowEvents = ["focus", "pointerdown", "keydown"] as const
    for (const name of windowEvents) window.addEventListener(name, update, { passive: true })
    document.addEventListener("visibilitychange", update)
    return () => {
      for (const name of windowEvents) window.removeEventListener(name, update)
      document.removeEventListener("visibilitychange", update)
    }
  }, [])

  useEffect(() => {
    if (sessionId === undefined) return
    return () => releaseUnread(sessionId)
  }, [sessionId])

  const unreadAt = AsyncResult.isSuccess(sessions)
    ? sessions.value.find((session) => session.id === sessionId)?.unreadAt
    : undefined

  useEffect(() => {
    if (sessionId === undefined || unreadAt == null || isKeptUnread(sessionId)) return
    if (!isLooking()) return
    setUnread({ payload: { sessionId: SessionId.make(sessionId), unread: false } })
  }, [sessionId, unreadAt, attention, setUnread])

  return null
}
