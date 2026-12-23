import { describe, expect, it } from "vitest"
import { scrollEdges } from "@/features/chat/scrollEdges"

const PAGER = 60

describe("scrollEdges", () => {
  it("has nothing to scroll to when the row fits", () => {
    expect(scrollEdges({ scrollLeft: 0, clientWidth: 640, scrollWidth: 640, room: 640 })).toEqual({
      overflows: false,
      start: false,
      end: false,
    })
  })

  it("points at the end first, then at both sides, then at the start", () => {
    const at = (scrollLeft: number) =>
      scrollEdges({ scrollLeft, clientWidth: 640 - PAGER, scrollWidth: 1000, room: 640 })
    expect(at(0)).toEqual({ overflows: true, start: false, end: true })
    expect(at(180)).toEqual({ overflows: true, start: true, end: true })
    expect(at(420)).toEqual({ overflows: true, start: true, end: false })
  })

  it("drops the arrows once the row fits without them", () => {
    const { overflows } = scrollEdges({
      scrollLeft: 0,
      clientWidth: 640 - PAGER,
      scrollWidth: 620,
      room: 640,
    })
    expect(overflows).toBe(false)
  })

  it("ignores the fraction of a pixel a zoomed page leaves at either end", () => {
    expect(
      scrollEdges({ scrollLeft: 0.5, clientWidth: 640, scrollWidth: 640.8, room: 640 }),
    ).toEqual({ overflows: false, start: false, end: false })
  })
})
