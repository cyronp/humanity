import { describe, expect, it } from "vitest"
import { STATUS_TONE, TONE_TEXT } from "@/features/session/statusTone"

describe("STATUS_TONE", () => {
  it("gives every status of an open thread a colour of its own, and an ended one none", () => {
    const { ended, ...open } = STATUS_TONE
    const colours = Object.values(open).map((tone) =>
      tone === undefined ? undefined : TONE_TEXT[tone],
    )
    expect(colours).not.toContain(undefined)
    expect(new Set(colours).size).toBe(colours.length)
    expect(ended).toBeUndefined()
  })
})
