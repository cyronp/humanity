const BAYER = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
] as const

export const ditherThreshold = (column: number, row: number): number =>
  ((BAYER[row % 8]?.[column % 8] ?? 0) + 0.5) / 64

export type Density = (across: number) => (down: number) => number

const ridge = (across: number, seconds: number): number =>
  0.62 +
  0.19 * Math.sin(across * 7.1 + 0.6 + seconds * 0.42) +
  0.12 * Math.sin(across * 16.3 + 2.1 - seconds * 0.61) +
  0.05 * Math.sin(across * 31 + seconds * 0.97)

export const horizonAt =
  (seconds: number): Density =>
  (across) => {
    const height = ridge(across, seconds)
    return (down) => {
      const depth = (down - (1 - height)) / height
      if (depth <= 0) return 0
      const glow = 0.72 + 0.26 * Math.sin(across * 5.2 - seconds * 0.8 + down * 2.4)
      return Math.min(1, depth ** 1.6 * glow)
    }
  }

const FAINTEST = 0.35

export const ditherAlpha = (columns: number, rows: number, density: Density): Uint8Array => {
  const alpha = new Uint8Array(columns * rows)
  for (let column = 0; column < columns; column++) {
    const densityOf = density(column / columns)
    for (let row = 0; row < rows; row++) {
      const value = densityOf((row + 1) / rows)
      if (value <= ditherThreshold(column, row)) continue
      alpha[row * columns + column] = Math.round(255 * (FAINTEST + (1 - FAINTEST) * value))
    }
  }
  return alpha
}
