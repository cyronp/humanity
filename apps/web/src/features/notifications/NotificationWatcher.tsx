import { useAtomValue } from "@effect/atom-react"
import type { Session, SessionStatus, ThreadTelemetry } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useEffect, useRef } from "react"
import { isThreadShown } from "@/features/panes/shownThreads"
import { allSessionsAtom } from "@/features/session/atoms"
import { isLooking } from "@/features/sidebar/unread"
import { useAllTelemetry } from "@/features/telemetry/atoms"
import { useUiPreferences } from "@/lib/uiPreferences"
import {
  checksNotificationFor,
  notificationFor,
  notificationPermission,
  playChime,
  type ThreadNotification,
} from "./notify.ts"

const isWatching = (session: Session) => isLooking() && isThreadShown(session.id)

export function NotificationWatcher() {
  const sessions = useAtomValue(allSessionsAtom)
  const telemetry = useAllTelemetry()
  const [preferences] = useUiPreferences()
  const navigate = useNavigate()
  const statuses = useRef<Map<string, SessionStatus> | undefined>(undefined)
  const pullRequests = useRef<Map<string, ThreadTelemetry["pullRequest"]>>(new Map())

  const announce = useCallback(
    (session: Session, notification: ThreadNotification | undefined) => {
      if (notification === undefined || isWatching(session)) return
      if (preferences.notifySound) playChime()
      if (notificationPermission() !== "granted") return
      const shown = new Notification(notification.title, {
        body: notification.body,
        tag: `humanity-${session.id}`,
      })
      shown.onclick = () => {
        window.focus()
        void navigate({
          to: "/projects/$projectId/sessions/$sessionId",
          params: { projectId: session.projectId, sessionId: session.id },
        })
        shown.close()
      }
    },
    [navigate, preferences.notifySound],
  )

  useEffect(() => {
    if (!AsyncResult.isSuccess(sessions)) return
    const previous = statuses.current
    statuses.current = new Map(sessions.value.map((session) => [session.id, session.status]))
    if (previous === undefined) return
    for (const session of sessions.value) {
      announce(session, notificationFor(previous.get(session.id), session, preferences))
    }
  }, [sessions, preferences, announce])

  useEffect(() => {
    if (!AsyncResult.isSuccess(sessions)) return
    const previous = pullRequests.current
    pullRequests.current = new Map([...telemetry].map(([id, entry]) => [id, entry.pullRequest]))
    for (const session of sessions.value) {
      const entry = telemetry.get(session.id)
      if (entry === undefined) continue
      announce(
        session,
        checksNotificationFor(previous.get(session.id), session, entry, preferences),
      )
    }
  }, [sessions, telemetry, preferences, announce])

  return null
}
