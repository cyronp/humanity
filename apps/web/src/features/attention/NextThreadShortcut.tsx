import { useAtomValue } from "@effect/atom-react"
import { useNavigate, useParams } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useEffect, useMemo, useRef } from "react"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { foldRuns } from "@/features/compare/runs"
import { allSessionsAtom } from "@/features/session/atoms"
import { useAllTelemetry } from "@/features/telemetry/atoms"
import { insideTerminal, isMac, modShortcut } from "@/lib/shortcuts"
import { isNextThreadShortcut, nextThread, type NextReason, threadsFor } from "./nextThread.ts"

const TITLE: Readonly<Record<NextReason, string>> = {
  "needs-you": "Go to the next thread that needs you",
  review: "Go to the next thread to review",
  unread: "Go to the next unread thread",
}

export function NextThreadShortcut() {
  const sessions = useAtomValue(allSessionsAtom)
  const telemetry = useAllTelemetry()
  const navigate = useNavigate()
  const { sessionId } = useParams({ strict: false })
  const all = useMemo(() => (AsyncResult.isSuccess(sessions) ? sessions.value : []), [sessions])
  const next = useMemo(() => nextThread(all, telemetry, sessionId), [all, telemetry, sessionId])

  const jump = useCallback(() => {
    if (next === undefined) return
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: next.session.projectId, sessionId: next.session.id },
    })
  }, [navigate, next])

  const latest = useRef(jump)
  useEffect(() => {
    latest.current = jump
  }, [jump])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isNextThreadShortcut(event, isMac()) || insideTerminal(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      latest.current()
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [])

  const reason = next?.reason
  const count = reason === undefined ? 0 : threadsFor(reason, foldRuns(all), telemetry).length
  const commands = useMemo(
    (): ReadonlyArray<PaletteCommand> =>
      reason === undefined
        ? []
        : [
            {
              id: "thread.next-needing-you",
              title: TITLE[reason],
              group: "General",
              detail: count === 1 ? "1 thread" : `${count} threads`,
              shortcut: modShortcut("J"),
              keywords: ["waiting", "input", "error", "review", "unread", "jump", "attention"],
              run: () => latest.current(),
            },
          ],
    [reason, count],
  )
  usePaletteCommands("attention", commands)

  return null
}
