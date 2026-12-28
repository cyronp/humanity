import { useEffect, useEffectEvent } from "react"
import { useIsActivePane } from "./activePane.ts"
import { insideTerminal, isMac, matchesShortcut, type ShortcutId } from "./shortcuts.ts"

const MODAL =
  '[data-slot="dialog-content"], [data-slot="alert-dialog-content"], [data-slot="sheet-content"]'

export const insideEditor = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(".cm-editor") !== null

export const useShortcut = (
  id: ShortcutId,
  run: ((event: KeyboardEvent) => void) | undefined,
  skip?: (target: EventTarget | null) => boolean,
) => {
  const active = useIsActivePane()
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!active || run === undefined || event.repeat) return
    if (!matchesShortcut(id, event, isMac())) return
    if (insideTerminal(event.target) || skip?.(event.target) === true) return
    if (document.querySelector(MODAL) !== null) return
    event.preventDefault()
    event.stopPropagation()
    run(event)
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener("keydown", listener, true)
    return () => window.removeEventListener("keydown", listener, true)
  }, [])
}
