import type { PlanUsage } from "@humanity/contracts"
import { useEffect, useState } from "react"
import { type UsageLimit, usageLimit } from "./usage.ts"

const LONGEST_TIMER_MS = 2 ** 31 - 1

export const useUsageLimit = (
  error: string | null,
  plan: PlanUsage | null,
): UsageLimit | undefined => {
  const [now, setNow] = useState(() => new Date())
  const limit = usageLimit(error, plan, now)
  const resetsAt = limit?.resetsAt ?? null
  useEffect(() => {
    if (resetsAt === null) return
    const left = Math.max(0, Date.parse(resetsAt) - Date.now())
    const timer = window.setTimeout(() => setNow(new Date()), Math.min(left, LONGEST_TIMER_MS))
    return () => window.clearTimeout(timer)
  }, [resetsAt])
  return limit
}
