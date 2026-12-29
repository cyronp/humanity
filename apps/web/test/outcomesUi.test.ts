import { ProjectId, SessionId, type Attempt, type UsageForecast } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  attemptNote,
  attemptsShown,
  costOf,
  firstPass,
  outcomeName,
  periodStart,
} from "../src/features/outcomes/outcomes.ts"
import { forecastBasis, forecastHeadline } from "../src/features/usage/forecast.ts"

const attempt = (id: string, more: Partial<Attempt> = {}): Attempt => ({
  sessionId: SessionId.make(id),
  projectId: ProjectId.make("p"),
  title: id,
  groupId: null,
  kind: "single",
  provider: "claude-code",
  model: "opus",
  requested: null,
  effort: null,
  category: "backend",
  categoryEdited: false,
  submittedAt: "2026-01-01T12:00:00.000Z",
  first: "passed",
  firstAt: null,
  verifiedAt: null,
  waitingMs: 0,
  tokens: 0,
  costUsd: null,
  excluded: false,
  ...more,
})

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

describe("outcomes", () => {
  it("shows the sample behind a rate, and no rate without one", () => {
    expect(firstPass({ passedFirst: 0, evaluated: 0 }).rate).toBe("Unknown")
    const rate = firstPass({ passedFirst: 3, evaluated: 4 })
    expect(rate.rate).toBe("75%")
    expect(rate.detail).toMatch(/^3 of 4, likely \d+%–\d+%$/)
  })

  it("never shows an unknown cost as free, and says when some are missing", () => {
    expect(costOf({ costUsd: null, costCoverage: 0, attempts: 2 }).cost).toBe("Unknown")
    expect(costOf({ costUsd: 1.5, costCoverage: 1, attempts: 2 })).toEqual({
      cost: "$1.50",
      detail: "1 of 2 priced",
    })
  })

  it("keeps a first failure visible after a later pass", () => {
    expect(attemptNote(attempt("a", { first: "failed", verifiedAt: after(1) }))).toBe(
      "Failed first, passed later",
    )
    expect(attemptNote(attempt("a", { kind: "forked", first: "pending" }))).toBe(
      "Fork · Not evaluated",
    )
  })

  it("lists the newest attempts first", () => {
    const shown = attemptsShown([attempt("a"), attempt("b", { submittedAt: after(5) })], {})
    expect(shown.map((each) => each.title)).toEqual(["b", "a"])
  })

  it("names a model it does not know by what was recorded", () => {
    expect(outcomeName({ provider: "codex", model: "gpt-x", requested: null }, [])).toBe("gpt-x")
    expect(outcomeName({ provider: "codex", model: null, requested: null }, [])).toMatch(/default$/)
  })

  it("starts a period that many days ago", () => {
    expect(periodStart("all", new Date(NOW))).toBeUndefined()
    expect(periodStart("week", new Date(NOW))).toBe("2025-12-25T12:00:00.000Z")
  })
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
