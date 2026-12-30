import { describe, expect, it } from "vitest"
import { menuSideForRect } from "@/features/chat/composerMenu"

describe("composer menu placement", () => {
  it("opens above the composer when it fits below the header", () => {
    expect(menuSideForRect({ top: 758, bottom: 884 }, 900, 405)).toBe("top")
    expect(menuSideForRect({ top: 578, bottom: 704 }, 720, 405)).toBe("top")
  })

  it("opens below the composer when above is too tight and below has more room", () => {
    expect(menuSideForRect({ top: 387, bottom: 513 }, 900, 405)).toBe("bottom")
    expect(menuSideForRect({ top: 297, bottom: 423 }, 720, 405)).toBe("bottom")
    expect(menuSideForRect({ top: 245, bottom: 371 }, 800, 350)).toBe("bottom")
  })

  it("stays above when neither side fits and above still has more room", () => {
    expect(menuSideForRect({ top: 400, bottom: 526 }, 800, 405)).toBe("top")
  })

  it("stays above on a centered composer when the menu fits below the header", () => {
    expect(menuSideForRect({ top: 387, bottom: 513 }, 900, 280)).toBe("top")
  })
})
