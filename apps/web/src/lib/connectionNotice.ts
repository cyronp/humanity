import { useEffect, useState, useSyncExternalStore } from "react"
import { createClaims, useClaim, useClaimed } from "./claims.ts"
import { socketStore } from "./connection.ts"

export const CONNECTION_GRACE_MS = 1500

const composerClaims = createClaims()

export const useClaimConnectionNotice = (): void => useClaim(composerClaims)

export const useConnectionNoticeClaimed = (): boolean => useClaimed(composerClaims)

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
