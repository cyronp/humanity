import { useEffect, useMemo, useRef } from "react"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { insideTerminal, isMac, modShortcut } from "@/lib/shortcuts"
import { isNextThreadShortcut } from "./nextThread.ts"
import { useNextThread } from "./useNextThread.ts"

export function NextThreadShortcut() {
  const { waiting, jump } = useNextThread()
  const count = waiting.length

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

  const commands = useMemo(
    (): ReadonlyArray<PaletteCommand> =>
      count === 0
        ? []
        : [
            {
              id: "thread.next-needing-you",
              title: "Go to the next thread that needs you",
              group: "General",
              detail: count === 1 ? "1 thread" : `${count} threads`,
              shortcut: modShortcut("J"),
              keywords: ["waiting", "input", "error", "jump", "attention"],
              run: () => latest.current(),
            },
          ],
    [count],
  )
  usePaletteCommands("attention", commands)

  return null
}
