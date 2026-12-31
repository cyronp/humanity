import { useAtomSet, useAtomValue } from "@effect/atom-react"
import type { Session, SessionStatus, ThreadTelemetry } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useEffect, useEffectEvent, useRef } from "react"
import { inFocusMode } from "@/features/focus/focusState"
import { isThreadShown } from "@/features/panes/shownThreads"
import { inboxOpenAtom } from "@/features/review/ApprovalInbox"
import { allSessionsAtom } from "@/features/session/atoms"
import { isLooking } from "@/features/sidebar/unread"
import { useAllTelemetry } from "@/features/telemetry/atoms"
import { useUiPreferences } from "@/lib/uiPreferences"
import {
  checksNotificationFor,
  notificationFor,
  notificationPermission,
  playChime,
  statusForNews,
  type ThreadNotification,
} from "./notify.ts"
import { foldBurst, inQuietHours, type PendingNotification } from "./triage.ts"

const isWatching = (sessionId: Session["id"]) => isLooking() && isThreadShown(sessionId)

/** How long to wait for more news, so a burst is told once. */
const BURST_MS = 1_200

export function NotificationWatcher() {
  const sessions = useAtomValue(allSessionsAtom)
  const telemetry = useAllTelemetry()
  const [preferences] = useUiPreferences()
  const navigate = useNavigate()
  const openInbox = useAtomSet(inboxOpenAtom)
  const statuses = useRef<Map<string, SessionStatus> | undefined>(undefined)
  const pullRequests = useRef<Map<string, ThreadTelemetry["pullRequest"]>>(new Map())
  const pending = useRef<ReadonlyArray<PendingNotification>>([])
  const timer = useRef<number | undefined>(undefined)

  const flush = useEffectEvent(() => {
    timer.current = undefined
    // One the human went to see meanwhile is no news any more.
    const events = pending.current.filter((event) => !isWatching(event.sessionId))
    pending.current = []
    const burst = foldBurst(events)
    if (burst === undefined || inQuietHours(preferences, new Date())) return
    if (preferences.notifySound) playChime()
    if (notificationPermission() !== "granted") return
    const shown = new Notification(burst.title, { body: burst.body, tag: burst.tag })
    shown.onclick = () => {
      window.focus()
      if (burst.opensInbox) openInbox(true)
      else {
        const { projectId, sessionId } = burst.target
        void navigate({
          to: "/projects/$projectId/sessions/$sessionId",
          params: { projectId, sessionId },
        })
      }
      shown.close()
    }
  })

  const announce = useCallback((session: Session, notification: ThreadNotification | undefined) => {
    if (notification === undefined || isWatching(session.id)) return
    // Focus mode lets through what needs the human, not what can wait.
    if (inFocusMode() && notification.kind === "finished") return
    pending.current = [
      ...pending.current,
      { ...notification, sessionId: session.id, projectId: session.projectId },
    ]
  }, [])

  useEffect(() => {
    if (!AsyncResult.isSuccess(sessions)) return
    const previous = statuses.current
    statuses.current = new Map(
      sessions.value.map((session) => [session.id, statusForNews(session)]),
    )
    if (previous === undefined) return
    for (const session of sessions.value) {
      announce(session, notificationFor(previous.get(session.id), session, preferences))
    }
    if (pending.current.length > 0) timer.current ??= window.setTimeout(flush, BURST_MS)
  }, [sessions, preferences, announce])

  useEffect(() => {
    if (!AsyncResult.isSuccess(sessions)) return
    const previous = pullRequests.current
    // One telemetry leaves out for a moment, as after a reconnect, keeps what was known of it.
    pullRequests.current = new Map([
      ...previous,
      ...[...telemetry].map(([id, entry]) => [id, entry.pullRequest] as const),
    ])
    for (const session of sessions.value) {
      const entry = telemetry.get(session.id)
      if (entry === undefined) continue
      announce(
        session,
        checksNotificationFor(previous.get(session.id), session, entry, preferences),
      )
    }
    if (pending.current.length > 0) timer.current ??= window.setTimeout(flush, BURST_MS)
  }, [sessions, telemetry, preferences, announce])

  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      timer.current = undefined
    },
    [],
  )

  return null
}
