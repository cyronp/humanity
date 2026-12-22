import { describe, expect, it } from "vitest"
import { hiddenByInset } from "@/features/chat/useKeepEndVisible"

describe("hiddenByInset", () => {
  it("returns how far the last line would sit behind the taller chat box", () => {
    expect(hiddenByInset({ end: 700, bottom: 840, before: 140, after: 178 })).toBe(38)
  })

  it("leaves a short conversation that still fits where it is", () => {
    expect(hiddenByInset({ end: 300, bottom: 840, before: 140, after: 178 })).toBe(0)
  })

  it("leaves someone reading further up where they are", () => {
    expect(hiddenByInset({ end: 2400, bottom: 840, before: 140, after: 178 })).toBe(0)
  })
})
