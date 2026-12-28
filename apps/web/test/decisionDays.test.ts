import type { DecisionRecord } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { byDay } from "@/features/decisions/days"

const record = (id: string, at: Date) => ({ id, createdAt: at.toISOString() }) as DecisionRecord

describe("byDay", () => {
  it("groups the records by local day, in the order they came", () => {
    const now = new Date(2026, 0, 2, 9)
    const days = byDay(
      [
        record("a", new Date(2026, 0, 2, 8)),
        record("b", new Date(2026, 0, 2, 0, 1)),
        record("c", new Date(2026, 0, 1, 23, 59)),
        record("d", new Date(2025, 11, 30, 12)),
      ],
      now,
    )
    expect(days.map(({ records }) => records.map(({ id }) => id))).toEqual([
      ["a", "b"],
      ["c"],
      ["d"],
    ])
    expect(days.slice(0, 2).map(({ day }) => day)).toEqual(["Today", "Yesterday"])
    expect(days[2]?.day).toContain("2025")
  })
})
