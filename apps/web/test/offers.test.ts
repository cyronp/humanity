import { describe, expect, it } from "vitest"
import { soundsLikeRule } from "@/features/workflow/offers"

describe("soundsLikeRule", () => {
  it("notices how to work from now on", () => {
    for (const text of [
      "Always run the tests before you finish.",
      "Fix the header. Never edit generated files",
      "Use npm here, and always pin versions",
      "From now on, write tests first",
      "Please remember that prices are in cents",
    ]) {
      expect(soundsLikeRule(text), text).toBe(true)
    }
  })

  it("leaves a plain request alone", () => {
    for (const text of [
      "Fix the date picker that never closes",
      "Why does this always return null?",
      "Do you remember the last bug?",
      `Always ${"x".repeat(700)}`,
    ]) {
      expect(soundsLikeRule(text), text).toBe(false)
    }
  })
})
