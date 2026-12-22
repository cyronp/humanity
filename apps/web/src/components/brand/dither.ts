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

const ridge = (across: number): number =>
  0.62 + 0.2 * Math.sin(across * 7.1 + 0.6) + 0.12 * Math.sin(across * 16.3 + 2.1)

export const horizonDensity = (across: number, down: number): number => {
  const height = ridge(across)
  const depth = (down - (1 - height)) / height
  return depth <= 0 ? 0 : Math.min(1, depth ** 1.8 * 0.75)
}

export const ditherMask = (
  columns: number,
  rows: number,
  density: (across: number, down: number) => number = horizonDensity,
): Uint8Array =>
  Uint8Array.from({ length: columns * rows }, (_, index) => {
    const column = index % columns
    const row = Math.floor(index / columns)
    return density(column / columns, (row + 1) / rows) > ditherThreshold(column, row) ? 1 : 0
  })
