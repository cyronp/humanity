import { useEffect, useSyncExternalStore } from "react"

export const createClaims = () => {
  let count = 0
  const listeners = new Set<() => void>()
  const add = (step: number) => {
    count += step
    for (const listener of listeners) listener()
  }
  return {
    claimed: (): boolean => count > 0,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    claim: (): (() => void) => {
      let held = true
      add(1)
      return () => {
        if (!held) return
        held = false
        add(-1)
      }
    },
  }
}

export type Claims = ReturnType<typeof createClaims>

export const useClaim = (claims: Claims): void => useEffect(() => claims.claim(), [claims])

export const useClaimed = (claims: Claims): boolean =>
  useSyncExternalStore(claims.subscribe, claims.claimed)
