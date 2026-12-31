import { describe, expect, it, vi } from "vitest"
import { keepsMost, shiftOf } from "@/components/motion/Reorder"
import { glideBehavior, isNear } from "@/lib/motion"
import { slideFrames } from "@/lib/slideSelection"

const reduced = (matches: boolean) => vi.stubGlobal("window", { matchMedia: () => ({ matches }) })

describe("shiftOf", () => {
  it("moves a row from its old place to its new one", () => {
    expect(shiftOf({ left: 0, top: 10 }, { left: 0, top: 70 }, 900)).toEqual({
      _tag: "move",
      x: 0,
      y: -60,
    })
  })

  it("leaves a row that did not move", () => {
    expect(shiftOf({ left: 0, top: 10 }, { left: 0.4, top: 10 }, 900)).toBeUndefined()
  })

  it("fades in a row that is new or comes from off the screen", () => {
    expect(shiftOf(undefined, { left: 0, top: 10 }, 900)).toEqual({ _tag: "appear" })
    expect(shiftOf({ left: 0, top: 2000 }, { left: 0, top: 10 }, 900)).toEqual({ _tag: "appear" })
  })
})

describe("keepsMost", () => {
  const keys = (text: string) => new Set(text.split(""))

  it("holds while at least half of the rows stay", () => {
    expect(keepsMost(keys("abcd"), keys("abxy"))).toBe(true)
    expect(keepsMost(keys("abcd"), keys("axyz"))).toBe(false)
  })

  it("holds when a single row comes or goes", () => {
    expect(keepsMost(keys("a"), keys("ab"))).toBe(true)
  })

  it("does not hold for a list that was empty or becomes empty", () => {
    expect(keepsMost(new Set(), keys("a"))).toBe(false)
    expect(keepsMost(keys("a"), new Set())).toBe(false)
  })
})

describe("slideFrames", () => {
  it("starts on the old selection and ends on the new one", () => {
    expect(
      slideFrames(
        { left: 10, top: 5, width: 40, height: 20 },
        { left: 60, top: 5, width: 80, height: 24 },
      ),
    ).toEqual([
      { translate: "-50px 0px", width: "40px", height: "20px" },
      { translate: "0px 0px", width: "80px", height: "24px" },
    ])
  })
})

describe("glideBehavior", () => {
  it("glides over a short way and jumps over a long one", () => {
    reduced(false)
    expect(isNear(-1200, 800)).toBe(true)
    expect(glideBehavior(1200, 800)).toBe("smooth")
    expect(glideBehavior(1201, 800)).toBe("instant")
  })

  it("jumps when the system asks for less motion", () => {
    reduced(true)
    expect(glideBehavior(100, 800)).toBe("instant")
  })
})
