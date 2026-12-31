import { describe, it, expect } from "vitest"
import { usagePace } from "../src/features/session/pace.ts"

describe("usage pace", () => {
  const now = Date.parse("2026-11-01T00:00:00Z")
  const row = {
    label: "Gemini 5-hour limit",
    blocking: false,
    utilization: 57,
    resetsAt: new Date(now + 3 * 3600000).toISOString(),
  }
  it("compares consumption to elapsed time in points", () => {
    expect(usagePace(row, now)).toEqual({ expected: 40, used: 57, difference: 17 })
    expect(usagePace({ ...row, utilization: 30 }, now)?.difference).toBe(-10)
  })
  it("does not estimate unknown, expired or implausible windows", () => {
    for (const resetsAt of [
      null,
      "invalid",
      new Date(now).toISOString(),
      new Date(now + 86400000).toISOString(),
    ]) {
      expect(usagePace({ ...row, resetsAt }, now)).toBeUndefined()
    }
    expect(usagePace({ ...row, label: "Monthly limit" }, now)).toBeUndefined()
  })
})
