import { useEffect, useState, useSyncExternalStore } from "react"
import { socketStore } from "./connection.ts"

export const CONNECTION_GRACE_MS = 1500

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

const composerClaims = createClaims()

export const useClaimConnectionNotice = (): void => useEffect(() => composerClaims.claim(), [])

export const useConnectionNoticeClaimed = (): boolean =>
  useSyncExternalStore(composerClaims.subscribe, composerClaims.claimed)

export const useConnectionLost = (): boolean => {
  const state = useSyncExternalStore(socketStore.subscribe, socketStore.get)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (state !== "lost") return
    const timer = window.setTimeout(() => setShown(true), CONNECTION_GRACE_MS)
    return () => {
      window.clearTimeout(timer)
      setShown(false)
    }
  }, [state])
  return state === "lost" && shown
}
