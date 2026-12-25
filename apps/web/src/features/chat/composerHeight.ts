export const COMPOSER_MAX_HEIGHT = 540

/** Let go at its smallest, the box goes back to growing with its text. */
export const settledHeight = (size: number, min: number): number | null =>
  size <= min ? null : size
