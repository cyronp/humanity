import { useAtomValue } from "@effect/atom-react"
import type { TurnChanges } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"

interface ShownTurn {
  readonly sessionId: string
  readonly changes: TurnChanges
}

const shownAtom = Atom.make<ShownTurn | undefined>(undefined).pipe(Atom.keepAlive)
const openers = new Set<() => void>()

/** Shows what one turn changed in Source control, and opens it. */
export const showTurnChanges = (sessionId: string, changes: TurnChanges): void => {
  registry.set(shownAtom, { sessionId, changes })
  for (const open of openers) open()
}

export const hideTurnChanges = (): void => registry.set(shownAtom, undefined)

export const onTurnChangesShown = (listener: () => void) => {
  openers.add(listener)
  return () => void openers.delete(listener)
}

export const useShownTurn = (sessionId: string): TurnChanges | undefined => {
  const shown = useAtomValue(shownAtom)
  return shown?.sessionId === sessionId ? shown.changes : undefined
}
