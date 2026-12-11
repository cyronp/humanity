import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"

const errorCountAtom = Atom.family((_sessionId: string) => Atom.make(0).pipe(Atom.keepAlive))

export const setPageErrorCount = (sessionId: string, count: number) =>
  registry.set(errorCountAtom(sessionId), count)

export const usePageErrorCount = (sessionId: string): number =>
  useAtomValue(errorCountAtom(sessionId))
