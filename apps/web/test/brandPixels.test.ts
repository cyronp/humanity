import { describe, expect, it } from "vitest"
import { BRAND_GRID, brandPixels } from "@/components/brand/brandPixels"
import { ditherAlpha, ditherThreshold, horizonAt } from "@/components/brand/dither"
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

describe("the pixel horizon", () => {
  const litCount = (alpha: Uint8Array) => alpha.filter((value) => value > 0).length

  it("lights nothing at zero, everything at one and half at a half", () => {
    const lit = (density: number) => litCount(ditherAlpha(8, 8, () => () => density))
    expect(lit(0)).toBe(0)
    expect(lit(1)).toBe(64)
    expect(lit(0.5)).toBe(32)
    expect(ditherThreshold(8, 8)).toBe(ditherThreshold(0, 0))
  })

  it("drifts with time, and always fades out before the top", () => {
    const frames = [0, 2, 40].map((seconds) => ditherAlpha(120, 48, horizonAt(seconds)))
    expect(frames[0]).not.toEqual(frames[1])
    for (const frame of frames) {
      expect(litCount(frame.slice(0, 120))).toBe(0)
      expect(litCount(frame.slice(-120))).toBeGreaterThan(30)
    }
  })
})
