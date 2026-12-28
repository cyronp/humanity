export interface ThreadSignal<A> {
  readonly heard: (thread: string | undefined) => boolean
  readonly send: (thread: string | undefined, value: A) => boolean
  readonly listen: (thread: string, listener: (value: A) => void) => () => void
}

export const threadSignal = <A = void>(): ThreadSignal<A> => {
  const threads = new Map<string, Set<(value: A) => void>>()
  const listenersOf = (thread: string | undefined) =>
    thread === undefined ? undefined : threads.get(thread)
  return {
    heard: (thread) => listenersOf(thread) !== undefined,
    send: (thread, value) => {
      const listeners = listenersOf(thread)
      if (listeners === undefined) return false
      for (const listener of [...listeners]) listener(value)
      return true
    },
    listen: (thread, listener) => {
      const listeners = threads.get(thread) ?? new Set()
      threads.set(thread, listeners.add(listener))
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && threads.get(thread) === listeners) threads.delete(thread)
      }
    },
  }
}
