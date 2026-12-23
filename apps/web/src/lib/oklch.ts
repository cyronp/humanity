export interface Oklch {
  readonly l: number
  readonly c: number
  readonly h: number
}

export type Rgb = readonly [red: number, green: number, blue: number]

const trim = (value: number, digits: number) => Number(value.toFixed(digits))

export const oklchCss = ({ l, c, h }: Oklch, alpha?: number): string => {
  const chroma = trim(c, 4)
  const color = `${trim(l, 3)} ${chroma} ${chroma === 0 ? 0 : trim(h, 1)}`
  return alpha === undefined ? `oklch(${color})` : `oklch(${color} / ${trim(alpha * 100, 1)}%)`
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))

const encode = (value: number) =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055

const decode = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4

const toLinear = ({ l, c, h }: Oklch): Rgb => {
  const angle = (h * Math.PI) / 180
  const a = c * Math.cos(angle)
  const b = c * Math.sin(angle)
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ]
}

const inGamut = (color: Oklch): boolean =>
  toLinear(color).every((channel) => channel >= -0.0005 && channel <= 1.0005)

export const fitGamut = (color: Oklch): Oklch => {
  if (inGamut(color)) return color
  let low = 0
  let high = color.c
  for (let step = 0; step < 12; step++) {
    const middle = (low + high) / 2
    if (inGamut({ ...color, c: middle })) low = middle
    else high = middle
  }
  return { ...color, c: low }
}

export const oklchToRgb = (color: Oklch): Rgb => {
  const [red, green, blue] = toLinear(color)
  return [encode(clamp(red)), encode(clamp(green)), encode(clamp(blue))]
}

export const rgbToOklch = (rgb: Rgb): Oklch => {
  const [red, green, blue] = [decode(rgb[0]), decode(rgb[1]), decode(rgb[2])]
  const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
  const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
  const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
  const l = 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short
  const a = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short
  const b = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short
  const c = Math.hypot(a, b)
  return { l, c, h: c < 0.0005 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 }
}

export const hexToRgb = (hex: string): Rgb => {
  const digits = hex.slice(1)
  const full = digits.length < 6 ? [...digits].map((digit) => digit + digit).join("") : digits
  const channel = (at: number) => parseInt(full.slice(at, at + 2), 16) / 255
  return [channel(0), channel(2), channel(4)]
}

export const hexToOklch = (hex: string): Oklch => rgbToOklch(hexToRgb(hex))

export const blend = (top: Rgb, alpha: number, bottom: Rgb): Rgb => {
  const mix = (at: 0 | 1 | 2) => top[at] * alpha + bottom[at] * (1 - alpha)
  return [mix(0), mix(1), mix(2)]
}

const luminance = ([red, green, blue]: Rgb): number =>
  0.2126 * decode(red) + 0.7152 * decode(green) + 0.0722 * decode(blue)

export const contrastRatio = (one: Rgb, other: Rgb): number => {
  const [a, b] = [luminance(one), luminance(other)]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const ROUNDING = 0.03
const STEP = 0.005

export const readableOn = (color: Oklch, surfaces: ReadonlyArray<Rgb>, ratio: number): Oklch => {
  const levels = surfaces.map(luminance)
  const dark = levels.reduce((sum, level) => sum + level, 0) / levels.length < 0.18
  const hardest = surfaces[levels.indexOf(dark ? Math.max(...levels) : Math.min(...levels))]
  if (hardest === undefined) return color
  let next = color
  while (contrastRatio(oklchToRgb(next), hardest) < ratio + ROUNDING) {
    const l = next.l + (dark ? STEP : -STEP)
    if (l <= 0 || l >= 1) return { l: dark ? 1 : 0, c: 0, h: 0 }
    next = fitGamut({ l, c: color.c, h: color.h })
  }
  return next
}

export const oklchToHex = (color: Oklch): string =>
  `#${oklchToRgb(color)
    .map((channel) =>
      Math.round(channel * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`
