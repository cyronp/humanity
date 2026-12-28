import { useCallback, useState } from "react"
import { readStoredJson, writeStoredJson } from "./storage.ts"

const LIMIT = 200

export interface ThreadMemory<A> {
  readonly read: (thread: string) => A
  readonly write: (thread: string, value: A) => void
}

const recordOf = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

export const threadMemory = <A>(
  key: string,
  parse: (value: unknown) => A,
  worthKeeping: (value: A) => boolean,
): ThreadMemory<A> => ({
  read: (thread) => parse(recordOf(readStoredJson(key))[thread]),
  write: (thread, value) => {
    const { [thread]: _before, ...others } = recordOf(readStoredJson(key))
    const next = worthKeeping(value) ? { ...others, [thread]: value } : others
    writeStoredJson(key, Object.fromEntries(Object.entries(next).slice(-LIMIT)))
  },
})

export const useThreadMemory = <A>(memory: ThreadMemory<A>, thread: string) => {
  const [state, setState] = useState(() => ({ thread, value: memory.read(thread) }))
  const held = state.thread === thread ? state : { thread, value: memory.read(thread) }
  if (held !== state) setState(held)
  const change = useCallback(
    (next: (value: A) => A) =>
      setState((current) => {
        const value = next(current.thread === thread ? current.value : memory.read(thread))
        memory.write(thread, value)
        return { thread, value }
      }),
    [memory, thread],
  )
  return [held.value, change] as const
}
