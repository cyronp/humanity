import { describe, expect, it } from "vitest"
import { formatSuggested, readSuggestion, suggestedIdIn } from "../src/index.ts"

describe("a suggestion", () => {
  it("is found again by the id in the answer", () => {
    expect(suggestedIdIn(formatSuggested("3f0c-9a"))).toBe("3f0c-9a")
    expect(suggestedIdIn("Nothing was suggested. Suggested as x.")).toBeUndefined()
  })

  it("needs a kind and one statement that fits", () => {
    expect(readSuggestion({ kind: "rule", statement: "  Use npm  " })?.statement).toBe("Use npm")
    expect(readSuggestion({ kind: "rule", statement: " " })).toBeUndefined()
    expect(readSuggestion({ kind: "rule", statement: "x".repeat(601) })).toBeUndefined()
    expect(readSuggestion({ kind: "bookmark", statement: "Use npm" })).toBeUndefined()
  })
})
