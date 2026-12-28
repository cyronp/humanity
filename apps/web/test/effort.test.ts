import { describe, expect, it } from "vitest"
import { effortLabel, effortOptionsFor, effortStop } from "@/features/providers/effort"

describe("effortOptionsFor", () => {
  it("offers every level when the model does not say which it takes", () => {
    expect(effortOptionsFor(undefined).map((option) => option.value)).toEqual([
      "default",
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ])
  })

  it("offers Default and the model's own levels", () => {
    expect(effortOptionsFor(["low", "high"]).map((option) => option.value)).toEqual([
      "default",
      "low",
      "high",
    ])
  })

  it("offers only Default to a model that takes no effort", () => {
    expect(effortOptionsFor([]).map((option) => option.value)).toEqual(["default"])
  })
})

describe("effortLabel", () => {
  it("names the level, and Default for none", () => {
    expect(effortLabel("xhigh")).toBe("Extra high")
    expect(effortLabel(null)).toBe("Default")
  })
})

describe("effortStop", () => {
  it("starts at Default and gives each of the model's levels a stop", () => {
    const options = effortOptionsFor(["low", "high"])
    expect(effortStop(options, null)).toBe(0)
    expect(effortStop(options, "low")).toBe(1)
    expect(effortStop(options, "high")).toBe(2)
  })

  it("rests on the closest lower level when the model does not have the chosen one", () => {
    expect(effortStop(effortOptionsFor(["low", "high"]), "medium")).toBe(1)
    expect(effortStop(effortOptionsFor(["low", "high"]), "max")).toBe(2)
    expect(effortStop(effortOptionsFor(["high"]), "low")).toBe(0)
  })
})
