// Agents pause between turns. Letting go at once would let a computer nobody touched sleep there.
export const LINGER_MS = 60_000

export interface Blocker {
  readonly start: () => number
  readonly stop: (id: number) => void
}

/** Keeps the computer from sleeping while agents work. The screen may still turn off. */
export const makeKeepAwake = (blocker: Blocker, enabled: boolean) => {
  let working = false
  let on = enabled
  let held: number | undefined
  let letGo: ReturnType<typeof setTimeout> | undefined

  const release = () => {
    clearTimeout(letGo)
    letGo = undefined
    if (held !== undefined) blocker.stop(held)
    held = undefined
  }

  const update = () => {
    if (!on) return release()
    if (working) {
      clearTimeout(letGo)
      letGo = undefined
      held ??= blocker.start()
    } else if (held !== undefined) letGo ??= setTimeout(release, LINGER_MS)
  }

  return {
    setWorking: (next: boolean) => {
      working = next
      update()
    },
    setEnabled: (next: boolean) => {
      on = next
      update()
    },
  }
}
