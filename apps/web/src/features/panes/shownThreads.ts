import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"

const shownAtom = Atom.make<ReadonlyArray<string>>([]).pipe(Atom.keepAlive)

export const setShownThreads = (threads: ReadonlyArray<string>): void =>
  registry.set(shownAtom, threads)

export const useShownThreads = (): ReadonlyArray<string> => useAtomValue(shownAtom)

export const isThreadShown = (thread: string): boolean => registry.get(shownAtom).includes(thread)
