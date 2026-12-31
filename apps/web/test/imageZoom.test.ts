import { describe, expect, it } from "vitest"
import { fitScale, toggledZoom, wheelZoom } from "@/features/chat/imageZoom"

describe("zooming an image", () => {
  it("fits a large image with its margin and never enlarges a small one", () => {
    expect(fitScale({ w: 2000, h: 1000 }, { w: 1048, h: 1048 })).toBe(0.5)
    expect(fitScale({ w: 100, h: 100 }, { w: 1048, h: 1048 })).toBe(1)
  })

  it("starts from the fitted size and returns to it when zoomed all the way out", () => {
    const closer = wheelZoom(null, 0.5, -100)
    expect(closer).toBeGreaterThan(0.5)
    expect(wheelZoom(closer, 0.5, 100)).toBeNull()
    expect(wheelZoom(null, 0.5, 100)).toBeNull()
    expect(wheelZoom(8, 0.5, -100)).toBe(8)
  })

  it("goes to actual size on a click, or closer when that is what already shows", () => {
    expect(toggledZoom(null, 0.5)).toBe(1)
    expect(toggledZoom(null, 1)).toBe(2)
    expect(toggledZoom(3, 0.5)).toBeNull()
  })
})
