import { describe, expect, it } from "vitest"
import {
  clickStepOf,
  comparePixels,
  frameMismatches,
  mayHaveSideEffects,
  overlapsIn,
  type PixelImage,
  routeOf,
} from "../src/index.ts"

const image = (width: number, height: number, paint: (x: number, y: number) => number) => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const value = paint(x, y)
      data.set([value, value, value, 255], (y * width + x) * 4)
    }
  return { width, height, data } satisfies PixelImage
}

const frame = {
  url: "http://localhost:3000/a?x=1",
  width: 800,
  height: 600,
  scale: 1,
  scrollX: 0,
  scrollY: 0,
}

const element = {
  selector: "#go",
  label: "Next",
  tag: "button",
  type: "button",
  role: "",
  name: "",
  inForm: false,
}

describe("comparePixels", () => {
  it("counts only what changed outside the masks", () => {
    const before = image(10, 10, () => 0)
    const after = image(10, 10, (x, y) => (x < 2 && y < 2 ? 255 : 0))
    expect(comparePixels(before, after, []).changed).toBe(4)
    const masked = comparePixels(before, after, [{ x: 0, y: 0, width: 2, height: 1 }])
    expect([masked.changed, masked.compared]).toEqual([2, 98])
  })

  it("ignores rounding differences", () => {
    expect(
      comparePixels(
        image(2, 2, () => 100),
        image(2, 2, () => 110),
        [],
      ).changed,
    ).toBe(0)
  })
})

describe("frameMismatches", () => {
  it("ignores the port and names each other difference", () => {
    expect(frameMismatches(frame, { ...frame, url: "http://localhost:4000/a?x=1" })).toEqual([])
    expect(
      frameMismatches(frame, { ...frame, url: "http://localhost:3000/b", width: 400 }),
    ).toEqual(["Different pages", "Different sizes: 800×600 and 400×600"])
  })
})

describe("recorded steps", () => {
  it("asks before a click that may change something", () => {
    expect(mayHaveSideEffects(element)).toBe(false)
    expect(mayHaveSideEffects({ ...element, type: "submit" })).toBe(true)
    expect(mayHaveSideEffects({ ...element, type: "", inForm: true })).toBe(true)
    expect(mayHaveSideEffects({ ...element, label: "Delete account" })).toBe(true)
  })

  it("records nothing on a sensitive field", () => {
    expect(clickStepOf({ ...element, type: "password" })).toBeUndefined()
    expect(clickStepOf({ ...element, name: "card-number" })).toBeUndefined()
    expect(clickStepOf(element)?._tag).toBe("Click")
  })

  it("keeps only the route of a page, without its tokens", () => {
    expect(routeOf("http://localhost:3000/login?token=abc&page=2")).toBe(
      "/login?token=[hidden]&page=2",
    )
  })
})

describe("overlapsIn", () => {
  it("finds boxes that cover each other and lets borders touch", () => {
    const box = (selector: string, x: number) => ({ selector, x, y: 0, width: 10, height: 10 })
    expect(overlapsIn([box("a", 0), box("b", 10)])).toEqual([])
    expect(overlapsIn([box("a", 0), box("b", 5)])).toEqual([{ a: "a", b: "b", area: 50 }])
  })
})
