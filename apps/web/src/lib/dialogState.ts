import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { registry } from "./registry.ts"

export interface DialogState<T> {
  readonly show: (value: T) => void
  readonly close: () => void
  readonly use: () => T | undefined
}

/** What a dialog shown over the whole app is about. Undefined keeps it closed. */
export const dialogState = <T>(): DialogState<T> => {
  const atom = Atom.make<T | undefined>(undefined).pipe(Atom.keepAlive)
  return {
    show: (value) => registry.set(atom, value),
    close: () => registry.set(atom, undefined),
    use: () => useAtomValue(atom),
  }
}
