const LOWEST_HZ = 90
const HIGHEST_HZ = 5_000
const QUIET = 0.12

const heightAt = (spectrum: Uint8Array, bin: number): number => {
  const below = Math.floor(bin)
  const low = spectrum[below] ?? 0
  const high = spectrum[below + 1] ?? low
  const level = (low + (high - low) * (bin - below)) / 255
  return level < QUIET ? 0 : ((level - QUIET) / (1 - QUIET)) ** 1.1
}

export const barLevels = (
  spectrum: Uint8Array,
  hzPerBin: number,
  bars: number,
): ReadonlyArray<number> => {
  const middle = (bars - 1) / 2
  return Array.from({ length: bars }, (_, index) => {
    const away = middle === 0 ? 0 : Math.abs(index - middle) / middle
    const hz = LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ) ** away
    return heightAt(spectrum, hz / hzPerBin)
  })
}
