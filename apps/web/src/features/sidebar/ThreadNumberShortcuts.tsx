import { useAtomValue } from "@effect/atom-react"
import { useNavigate } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useMemo, useRef } from "react"
import { projectsAtom } from "@/features/projects/atoms"
import { allSessionsAtom } from "@/features/session/atoms"
import { useAllTelemetry } from "@/features/telemetry/atoms"
import { insideTerminal, isMac } from "@/lib/shortcuts"
import { closedGroupsAtom, sidebarGroupsAtom, sidebarPlaceAtom, threadFilterAtom } from "./atoms.ts"
import { knownPlace, placeFilter, threadsInPlace } from "./sidebarPlace.ts"
import { numberedThreads, threadAtNumber, threadNumberOf } from "./threadNumbers.ts"

export function ThreadNumberShortcuts() {
  const sessions = useAtomValue(allSessionsAtom)
  const projects = useAtomValue(projectsAtom)
  const filter = useAtomValue(threadFilterAtom)
  const storedPlace = useAtomValue(sidebarPlaceAtom)
  const groupsResult = useAtomValue(sidebarGroupsAtom)
  const closed = useAtomValue(closedGroupsAtom)
  const telemetry = useAllTelemetry()
  const navigate = useNavigate()

  const threads = useMemo(() => {
    if (!AsyncResult.isSuccess(sessions) || !AsyncResult.isSuccess(projects)) return []
    const byId = new Map(projects.value.map((project) => [project.id, project] as const))
    const all = sessions.value.flatMap((session) => {
      const project = byId.get(session.projectId)
      return project === undefined ? [] : [{ session, project }]
    })
    const place = knownPlace(storedPlace, projects.value)
    const groups =
      place.kind !== "needs-you" && AsyncResult.isSuccess(groupsResult) ? groupsResult.value : []
    return numberedThreads(
      threadsInPlace(all, place, telemetry),
      placeFilter(filter, place),
      telemetry,
      groups,
      closed,
    )
  }, [sessions, projects, filter, storedPlace, groupsResult, closed, telemetry])

  const latest = useRef(threads)
  useEffect(() => {
    latest.current = threads
  }, [threads])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const number = threadNumberOf(event, isMac())
      if (number === undefined || insideTerminal(event.target)) return
      const thread = threadAtNumber(latest.current, number)
      if (thread === undefined) return
      event.preventDefault()
      event.stopPropagation()
      void navigate({
        to: "/projects/$projectId/sessions/$sessionId",
        params: { projectId: thread.projectId, sessionId: thread.id },
      })
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [navigate])

  return null
}
