import { describe, expect, it } from "vitest"
import { isFromHuman, reportsIn } from "../src/index.ts"

describe("what threads report to the one that opened them", () => {
  it("is not the human's message, unless it came along with one", () => {
    const threads = [{ id: "a", finished: true }]
    expect(isFromHuman({ _tag: "user", text: "…", reports: { threads, alone: true } })).toBe(false)
    expect(isFromHuman({ _tag: "user", text: "go", reports: { threads, alone: false } })).toBe(true)
    expect(isFromHuman({ _tag: "user", text: "go" })).toBe(true)
  })

  it("is recognised in a thread from before reports were kept apart", () => {
    const text = '[Humanity] Delegated thread s-1 update:\n\nThread "Build": It finished its turn.'
    expect(reportsIn({ _tag: "user", text })).toEqual({
      threads: [{ id: "s-1", finished: true }],
      alone: true,
    })
    expect(reportsIn({ _tag: "user", text: `Why this? ${text}` })).toBeUndefined()
  })
})
