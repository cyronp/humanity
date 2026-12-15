import { isTypingTarget } from "@/lib/shortcuts"

let shown = false
const listeners = new Set<() => void>()

export const setShortcutsShown = (next: boolean) => {
  shown = next
  for (const listener of listeners) listener()
}

export const openShortcuts = () => setShortcutsShown(true)

export const isShortcutsShown = () => shown

export const subscribeShortcuts = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const isCheatsheetKey = (event: {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly target: EventTarget | null
}): boolean =>
  event.key === "?" &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.altKey &&
  !isTypingTarget(event.target) &&
  (typeof document === "undefined" || document.querySelector('[role="dialog"]') === null)
