import type { PlanRow } from "./usage.ts"

export const usagePace = (row: PlanRow, now: number) => {
  const match = /(?:^| )(\d+)-(minute|hour|day) limit$/i.exec(row.label)
  if (!match || !row.resetsAt || !Number.isFinite(row.utilization)) return
  const duration =
    Number(match[1]) * (match[2] === "day" ? 1440 : match[2] === "hour" ? 60 : 1) * 60000
  const left = Date.parse(row.resetsAt) - now
  if (!Number.isFinite(left) || left <= 0 || left > duration) return
  const expected = Math.round(100 * (1 - left / duration))
  const used = Math.round(Math.max(0, Math.min(100, row.utilization)))
  return { expected, used, difference: used - expected }
}
