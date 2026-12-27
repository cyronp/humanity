import { BRAND_GRID, type BrandPixel, brandPixels } from "./brandPixels.ts"

export const ASSEMBLE_MS = 900
export const SHIMMER_TICK_MS = 110

const RISE_MS = 260
const LEVELS = 4

const PIXELS = brandPixels()

const noise = (x: number, y: number): number => {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return value - Math.floor(value)
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))

const stepped = (value: number) => Math.round(value * LEVELS) / LEVELS

export const assembledShare = (pixel: BrandPixel, elapsed: number): number => {
  const fromGround = (BRAND_GRID - 1 - pixel.y) / (BRAND_GRID - 1)
  const start = (fromGround * 0.6 + noise(pixel.x, pixel.y) * 0.4) * (ASSEMBLE_MS - RISE_MS)
  return stepped(clamp((elapsed - start) / RISE_MS))
}

export const shimmerShare = (pixel: BrandPixel, time: number): number => {
  const sweep = Math.sin(pixel.x * 0.35 + pixel.y * 0.55 - time / 380)
  const grain = noise(pixel.x, pixel.y) * 0.5 - 0.25
  return 0.4 + 0.6 * stepped(clamp(0.5 + 0.5 * sweep + grain))
}

export interface MarkFrame {
  readonly assembled: number | undefined
  readonly shimmer: number | undefined
}

export const drawMark = (context: CanvasRenderingContext2D, side: number, frame: MarkFrame) => {
  const cell = side / BRAND_GRID
  context.clearRect(0, 0, side, side)
  for (const pixel of PIXELS) {
    const share =
      (frame.assembled === undefined ? 1 : assembledShare(pixel, frame.assembled)) *
      (frame.shimmer === undefined ? 1 : shimmerShare(pixel, frame.shimmer))
    if (share === 0) continue
    const { x, y } = pixel
    const left = Math.round(x * cell)
    const top = Math.round(y * cell)
    context.globalAlpha = pixel.opacity * share
    context.fillRect(left, top, Math.round((x + 1) * cell) - left, Math.round((y + 1) * cell) - top)
  }
}
