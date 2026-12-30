import type { SDKControlGetUsageResponse } from "@anthropic-ai/claude-agent-sdk"
import { describe, expect, it } from "vitest"
import { readPlanUsage } from "../src/claude/planUsage.ts"

const usageWith = (
  rateLimits: SDKControlGetUsageResponse["rate_limits"],
): SDKControlGetUsageResponse => ({
  session: {
    total_cost_usd: 0,
    total_api_duration_ms: 0,
    total_duration_ms: 0,
    total_lines_added: 0,
    total_lines_removed: 0,
    model_usage: {},
  },
  subscription_type: "max",
  rate_limits_available: rateLimits !== null,
  rate_limits: rateLimits,
  behaviors: null,
})

describe("readPlanUsage", () => {
  it("returns undefined when rate limits are unavailable", () => {
    expect(readPlanUsage(usageWith(null))).toBeUndefined()
  })

  it("reads five-hour, seven-day, and model-scoped windows", () => {
    expect(
      readPlanUsage(
        usageWith({
          five_hour: { utilization: 25, resets_at: "2026-12-30T22:00:00Z" },
          seven_day: { utilization: 40, resets_at: "2027-01-04T00:00:00Z" },
          model_scoped: [
            { display_name: "Opus", utilization: 60, resets_at: "2027-01-04T00:00:00Z" },
          ],
          seven_day_opus: { utilization: 60, resets_at: "2027-01-04T00:00:00Z" },
          seven_day_sonnet: { utilization: 15, resets_at: "2027-01-04T00:00:00Z" },
        }),
      ),
    ).toEqual({
      fiveHour: { utilization: 25, resetsAt: "2026-12-30T22:00:00Z" },
      sevenDay: { utilization: 40, resetsAt: "2027-01-04T00:00:00Z" },
      models: [
        { name: "Opus", utilization: 60, resetsAt: "2027-01-04T00:00:00Z" },
        { name: "Sonnet", utilization: 15, resetsAt: "2027-01-04T00:00:00Z" },
      ],
    })
  })

  it("falls back to seven_day_opus and seven_day_sonnet when model_scoped is absent", () => {
    expect(
      readPlanUsage(
        usageWith({
          five_hour: { utilization: 10, resets_at: null },
          seven_day: null,
          seven_day_opus: { utilization: 80, resets_at: "2027-01-04T00:00:00Z" },
          seven_day_sonnet: { utilization: null, resets_at: null },
        }),
      ),
    ).toEqual({
      fiveHour: { utilization: 10, resetsAt: null },
      sevenDay: null,
      models: [{ name: "Opus", utilization: 80, resetsAt: "2027-01-04T00:00:00Z" }],
    })
  })
})
