import { describe, expect, it } from "vitest"
import { slideOffset } from "@/lib/tooltipSlide"

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
})

describe("slideOffset", () => {
  it("starts centred on the last tooltip, whatever the two widths", () => {
    expect(slideOffset(box(0, 10, 40, 20), box(100, 10, 80, 20), "bottom")).toEqual({
      x: -120,
      y: 0,
    })
  })

  it("keeps the edge next to the trigger in line when the heights differ", () => {
    expect(slideOffset(box(0, 0, 40, 40), box(0, 20, 40, 20), "top")).toEqual({ x: 0, y: 0 })
    expect(slideOffset(box(0, 20, 40, 40), box(0, 20, 40, 20), "bottom")).toEqual({ x: 0, y: 0 })
  })

  it("moves along the column for tooltips beside their triggers", () => {
    expect(slideOffset(box(50, 0, 40, 20), box(50, 30, 90, 20), "right")).toEqual({ x: 0, y: -30 })
    expect(slideOffset(box(50, 0, 40, 20), box(0, 30, 90, 20), "left")).toEqual({ x: 0, y: -30 })
  })

  it("keeps the aligned edges in line when the sizes differ", () => {
    const [short, tall] = [box(50, 0, 40, 20), box(50, 30, 40, 100)]
    expect(slideOffset(short, tall, "right", "start")).toEqual({ x: 0, y: -30 })
    expect(slideOffset(short, tall, "right", "end")).toEqual({ x: 0, y: -110 })
  })
})
