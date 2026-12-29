import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"

// Kept in memory only: the stored panels are never changed, so leaving restores them as they were.
const focusModeAtom = Atom.make(false).pipe(Atom.keepAlive)

let focusedBefore: Element | null = null

export const inFocusMode = (): boolean => registry.get(focusModeAtom)
export const useFocusMode = (): boolean => useAtomValue(focusModeAtom)

export const setFocusMode = (on: boolean): void => {
  if (registry.get(focusModeAtom) === on) return
  if (on) focusedBefore = document.activeElement
  registry.set(focusModeAtom, on)
}
export const toggleFocusMode = (): void => setFocusMode(!inFocusMode())

/** Puts the focus back where it was, unless the human has moved it since. */
export const restoreFocus = (): void => {
  const active = document.activeElement
  const last = focusedBefore
  focusedBefore = null
  if (active !== null && active !== document.body) return
  if (last instanceof HTMLElement && last.isConnected) last.focus()
}
