import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { SessionId } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useState } from "react"
import { useShownThreads } from "@/features/panes/shownThreads"
import { allSessionsAtom, setUnreadAtom } from "@/features/session/atoms"
import { isKeptUnread, isLooking, releaseUnread } from "./unread.ts"

export function UnreadWatcher() {
  const threads = useShownThreads()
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

  return threads.map((thread) => (
    <ReadWhileShown key={thread} sessionId={thread} attention={attention} />
  ))
}

function ReadWhileShown({
  sessionId,
  attention,
}: {
  readonly sessionId: string
  readonly attention: number
}) {
  const sessions = useAtomValue(allSessionsAtom)
  const setUnread = useAtomSet(setUnreadAtom)
  const unreadAt = AsyncResult.isSuccess(sessions)
    ? sessions.value.find((session) => session.id === sessionId)?.unreadAt
    : undefined

  useEffect(() => () => releaseUnread(sessionId), [sessionId])

  useEffect(() => {
    if (unreadAt == null || isKeptUnread(sessionId) || !isLooking()) return
    setUnread({ payload: { sessionId: SessionId.make(sessionId), unread: false } })
  }, [sessionId, unreadAt, attention, setUnread])

  return null
}
