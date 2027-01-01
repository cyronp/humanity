import { useAtomValue } from "@effect/atom-react"
import { useNavigate, useParams } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useMemo, useRef } from "react"
import { threadProjectsAtom } from "@/features/projects/atoms"
import { allSessionsAtom } from "@/features/session/atoms"
import { useAllTelemetry } from "@/features/telemetry/atoms"
import { insideTerminal, isMac } from "@/lib/shortcuts"
import { insideEditor, useShortcut } from "@/lib/useShortcut"
import {
  closedGroupsAtom,
  sidebarGroupsAtom,
  threadFilterAtom,
  unfoldedTeamsAtom,
} from "./atoms.ts"
import { ancestorsOf } from "./threadTree.ts"
import { numberedThreads, threadAtNumber, threadNumberOf, threadStep } from "./threadNumbers.ts"

const insidePopup = (target: EventTarget | null): boolean =>
  insideEditor(target) ||
  (target instanceof Element &&
    target.closest('[role="dialog"], [role="menu"], [role="listbox"]') !== null)

export function ThreadNumberShortcuts() {
  const sessions = useAtomValue(allSessionsAtom)
  const threadProjects = useAtomValue(threadProjectsAtom)
  const filter = useAtomValue(threadFilterAtom)
  const groupsResult = useAtomValue(sidebarGroupsAtom)
  const closed = useAtomValue(closedGroupsAtom)
  const unfolded = useAtomValue(unfoldedTeamsAtom)
  const telemetry = useAllTelemetry()
  const navigate = useNavigate()
  const { sessionId } = useParams({ strict: false })
  const current = AsyncResult.isSuccess(sessions)
    ? sessions.value.find((session) => session.id === sessionId)
    : undefined

  const threads = useMemo(() => {
    if (!AsyncResult.isSuccess(sessions) || !AsyncResult.isSuccess(threadProjects)) {
      return []
    }
    const byId = new Map(threadProjects.value.map((project) => [project.id, project] as const))
    const all = sessions.value.flatMap((session) => {
      const project = byId.get(session.projectId)
      return project === undefined ? [] : [{ session, project }]
    })
    const groups = AsyncResult.isSuccess(groupsResult) ? groupsResult.value : []
    const open = new Set([...unfolded, ...ancestorsOf(sessionId, sessions.value)])
    return numberedThreads(all, filter, telemetry, groups, closed, open)
  }, [sessions, threadProjects, filter, groupsResult, closed, telemetry, unfolded, sessionId])

  useShortcut(
    "thread.step",
    (event) => {
      const thread = threadStep(threads, current, event.key === "ArrowDown" ? 1 : -1)
      if (thread === undefined) return
      void navigate({
        to: "/projects/$projectId/sessions/$sessionId",
        params: { projectId: thread.projectId, sessionId: thread.id },
      })
    },
    insidePopup,
  )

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
