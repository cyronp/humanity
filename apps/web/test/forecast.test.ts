import type { UsageForecast } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { forecastBasis, forecastHeadline } from "../src/features/usage/forecast.ts"

const NOW = Date.parse("2026-01-01T12:00:00.000Z")
const after = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString()

const forecast = (more: Partial<UsageForecast> = {}): UsageForecast => ({
  provider: "claude-code",
  accountKey: "",
  window: "five_hour",
  state: "before_reset",
  utilization: 60,
  resetsAt: after(180),
  expectedAt: after(90),
  earliestAt: after(60),
  latestAt: after(120),
  observedFrom: after(-60),
  updatedAt: after(-2),
  samples: 5,
  note: null,
  ...more,
})

describe("usage forecast", () => {
  it("always gives a range", () => {
    expect(forecastHeadline(forecast(), NOW)).toMatch(/^Likely reached between .+ and .+, before/)
    expect(forecastHeadline(forecast({ state: "maybe", latestAt: null }), NOW)).toMatch(/^May be/)
  })

  it("promises nothing when it knows nothing", () => {
    expect(forecastHeadline(forecast({ state: "unknown", earliestAt: null }), NOW)).toBe(
      "No estimate.",
    )
  })

  it("says what it rests on", () => {
    const basis = forecastBasis(forecast({ note: "Few readings." }), NOW)
    expect(basis).toMatch(/^Few readings\. From 5 readings over .+, the last .+ ago\.$/)
  })
})
