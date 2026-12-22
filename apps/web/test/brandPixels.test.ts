import { describe, expect, it } from "vitest"
import { BRAND_GRID, brandPixels } from "@/components/brand/brandPixels"
import { ditherMask, ditherThreshold } from "@/components/brand/dither"
import { ASSEMBLE_MS, assembledShare, scattered, shimmerShare } from "@/components/brand/markFrames"

const pixels = brandPixels()

describe("brandPixels", () => {
  it("reads every run of the mark into single cells of the grid", () => {
    expect(brandPixels([[0.5, "M2 3h3v1h-3zM0 1h1v1h-1z"]])).toEqual([
      { x: 2, y: 3, opacity: 0.5 },
      { x: 3, y: 3, opacity: 0.5 },
      { x: 4, y: 3, opacity: 0.5 },
      { x: 0, y: 1, opacity: 0.5 },
    ])
    const cells = new Set(pixels.map(({ x, y }) => `${x},${y}`))
    expect(pixels.length).toBeGreaterThan(200)
    expect(cells.size).toBe(pixels.length)
    expect(pixels.every(({ x, y }) => Math.max(x, y) < BRAND_GRID)).toBe(true)
  })
})

describe("the living mark", () => {
  it("starts empty and ends whole", () => {
    expect(pixels.every((pixel) => assembledShare(pixel, 0) === 0)).toBe(true)
    expect(pixels.every((pixel) => assembledShare(pixel, ASSEMBLE_MS) === 1)).toBe(true)
  })

  it("never hides a pixel while it shimmers", () => {
    const shares = pixels.map((pixel) => shimmerShare(pixel, 1234))
    expect(Math.min(...shares)).toBeGreaterThanOrEqual(0.4)
    expect(Math.max(...shares)).toBeLessThanOrEqual(1)
  })

  it("pushes away only the pixels near the pointer", () => {
    const pixel = { x: 10, y: 10, opacity: 1 }
    expect(scattered(pixel, undefined)).toEqual({ x: 10, y: 10 })
    expect(scattered(pixel, { x: 20, y: 20 })).toEqual({ x: 10, y: 10 })
    expect(scattered(pixel, { x: 9.5, y: 10.5 }).x).toBeGreaterThan(10)
  })
})

describe("ditherMask", () => {
  it("lights nothing at zero, everything at one and half at a half", () => {
    const lit = (density: number) =>
      ditherMask(8, 8, () => density).reduce((total, cell) => total + cell, 0)
    expect(lit(0)).toBe(0)
    expect(lit(1)).toBe(64)
    expect(lit(0.5)).toBe(32)
    expect(ditherThreshold(8, 8)).toBe(ditherThreshold(0, 0))
  })
})
