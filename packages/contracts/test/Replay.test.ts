import { describe, expect, it } from "vitest"
import { breakInterval, type ChecksOutcome, nextProbe } from "../src/index.ts"

const revision = (
  id: string,
  ...outcomes: ReadonlyArray<ChecksOutcome | [ChecksOutcome, string]>
) => ({
  id,
  checks: outcomes.map((each) => ({
    suite: "test",
    definition: typeof each === "string" ? "a" : each[1],
    outcome: typeof each === "string" ? each : each[0],
  })),
})

describe("breakInterval", () => {
  it("finds the last pass and the first failure after it", () => {
    expect(
      breakInterval(
        [
          revision("1", "passed"),
          revision("2", "passed"),
          revision("3"),
          revision("4", "failed"),
          revision("5", "failed"),
        ],
        "test",
      ),
    ).toEqual({
      _tag: "Interval",
      lastPass: "2",
      firstFail: "4",
      between: ["3"],
      inconsistent: false,
    })
  })

  it("ignores timeouts and runs of another command", () => {
    expect(
      breakInterval(
        [revision("1", ["passed", "old"]), revision("2", "timeout"), revision("3", "failed")],
        "test",
      ),
    ).toEqual({ _tag: "NoPass", firstFail: "3" })
  })

  it("says when one state both passed and failed", () => {
    const interval = breakInterval([revision("1", "passed", "failed")], "test")
    expect(interval).toMatchObject({ _tag: "Interval", inconsistent: true })
  })

  it("knows when nothing failed", () => {
    expect(breakInterval([revision("1", "passed")], "test")).toEqual({ _tag: "NoFailure" })
  })
})

describe("nextProbe", () => {
  it("halves the interval until the two states touch", () => {
    expect(nextProbe({ low: 0, high: 8 })).toBe(4)
    expect(nextProbe({ low: 3, high: 4 })).toBeUndefined()
  })
})
