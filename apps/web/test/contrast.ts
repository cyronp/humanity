import { oklchToRgb } from "@/lib/oklch"

export type Rgba = readonly [red: number, green: number, blue: number, alpha: number]

const OKLCH = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+)%)?\)$/
const HEX = /^#[0-9a-f]{6}$/i

export const parseColor = (value: string): Rgba => {
  const match = OKLCH.exec(value)
  if (match !== null) {
    const [, l, c, h, alpha] = match
    const rgb = oklchToRgb({ l: Number(l), c: Number(c), h: Number(h) })
    return [...rgb, alpha === undefined ? 1 : Number(alpha) / 100]
  }
  if (!HEX.test(value)) throw new Error(`Not a colour this test reads: ${value}`)
  const channel = (at: number) => parseInt(value.slice(at, at + 2), 16) / 255
  return [channel(1), channel(3), channel(5), 1]
}

export const over = (top: Rgba, bottom: Rgba): Rgba => {
  const mix = (at: 0 | 1 | 2) => top[at] * top[3] + bottom[at] * (1 - top[3])
  return [mix(0), mix(1), mix(2), 1]
}

export const luminance = ([red, green, blue]: Rgba): number => {
  const linear = (value: number) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
}

export const contrast = (one: Rgba, other: Rgba): number => {
  const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b)
  return (high! + 0.05) / (low! + 0.05)
}
