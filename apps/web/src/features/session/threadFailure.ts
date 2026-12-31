import { useAtomValue } from "@effect/atom-react"
import type { Exit } from "effect"
import { Atom } from "effect/reactivity"
import { failureMessage } from "@/lib/errors"
import { registry } from "@/lib/registry"

export interface ThreadFailure {
  readonly title: string
  readonly message: string
}

const failureAtom = Atom.family((_sessionId: string) =>
  Atom.make<ThreadFailure | undefined>(undefined).pipe(Atom.keepAlive),
)

export const clearFailure = (sessionId: string) => registry.set(failureAtom(sessionId), undefined)

export const reportFailure = (
  sessionId: string,
  title: string,
  exit: Exit.Exit<unknown, unknown>,
) => {
  const message = failureMessage(exit)
  registry.set(failureAtom(sessionId), message === undefined ? undefined : { title, message })
}

export const useThreadFailure = (sessionId: string): ThreadFailure | undefined =>
  useAtomValue(failureAtom(sessionId))
