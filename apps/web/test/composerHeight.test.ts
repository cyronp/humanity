import { describe, expect, it } from "vitest"
import { settledHeight } from "@/features/chat/composerHeight"

describe("the message box's height", () => {
  it("keeps the height it was pulled to", () => {
    expect(settledHeight(300, 64)).toBe(300)
    expect(settledHeight(65, 64)).toBe(65)
  })

  it("goes back to growing with its text when let go at its smallest", () => {
    expect(settledHeight(64, 64)).toBeNull()
    expect(settledHeight(40, 64)).toBeNull()
  })
})
