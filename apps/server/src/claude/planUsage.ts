import type { SDKControlGetUsageResponse } from "@anthropic-ai/claude-agent-sdk"
import type { PlanUsage, PlanWindow } from "@humanity/contracts"

const planWindow = (
  window:
    { readonly utilization: number | null; readonly resets_at: string | null } | null | undefined,
): PlanWindow | null =>
  typeof window?.utilization === "number"
    ? { utilization: window.utilization, resetsAt: window.resets_at ?? null }
    : null

export const readPlanUsage = (usage: SDKControlGetUsageResponse): PlanUsage | undefined => {
  const limits = usage.rate_limits
  if (!limits) return undefined
  const models = (limits.model_scoped ?? []).flatMap((model) => {
    const window = planWindow(model)
    return window === null ? [] : [{ name: model.display_name, ...window }]
  })
  const hasModel = (needle: string) =>
    models.some((model) => model.name.toLowerCase().includes(needle))
  for (const [label, needle, raw] of [
    ["Opus", "opus", limits.seven_day_opus],
    ["Sonnet", "sonnet", limits.seven_day_sonnet],
  ] as const) {
    if (hasModel(needle)) continue
    const window = planWindow(raw)
    if (window !== null) models.push({ name: label, ...window })
  }
  return {
    fiveHour: planWindow(limits.five_hour),
    sevenDay: planWindow(limits.seven_day),
    models,
  }
}
