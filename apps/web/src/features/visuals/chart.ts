import { type ChartVisual, formatNumber, formatValue } from "@humanity/contracts"

const MAX_COLUMNS = 12
const MAX_COLUMN_LABEL = 14
const MAX_LABELED_COLUMNS = 8
const ZERO_BELOW = 0.5
const COMPACT_FROM = 10_000
const UNITS_ON_AXIS = /^[%$€£¥₩₹]$/

export const seriesColor = (index: number): string => `var(--chart-${index + 1})`

const valuesOf = (chart: ChartVisual): ReadonlyArray<number> =>
  chart.series.flatMap((series) => series.values.filter((value) => value !== null))

export const hasNegative = (chart: ChartVisual): boolean =>
  valuesOf(chart).some((value) => value < 0)

export const drawsRows = (chart: ChartVisual): boolean =>
  chart.type === "bar" &&
  !hasNegative(chart) &&
  (chart.labels.length > MAX_COLUMNS ||
    chart.labels.some((label) => label.length > MAX_COLUMN_LABEL))

export const labelsColumns = (chart: ChartVisual): boolean =>
  chart.type === "bar" &&
  chart.series.length === 1 &&
  chart.labels.length <= MAX_LABELED_COLUMNS &&
  !hasNegative(chart)

export const startsAtZero = (chart: ChartVisual): boolean => {
  const values = valuesOf(chart)
  const min = Math.min(...values)
  return chart.type !== "line" || (min >= 0 && min < Math.max(...values) * ZERO_BELOW)
}

export const maxValue = (chart: ChartVisual): number => Math.max(0, ...valuesOf(chart))

export const axisUnit = ({ unit }: ChartVisual): string | undefined =>
  unit == null || UNITS_ON_AXIS.test(unit) ? undefined : unit

export const axisFormat = (chart: ChartVisual): ((value: number) => string) => {
  const compact = valuesOf(chart).some((value) => Math.abs(value) >= COMPACT_FROM)
  return (value) =>
    axisUnit(chart) === undefined
      ? formatValue(value, chart.unit, compact)
      : formatNumber(value, compact)
}

export type PlotRow = Readonly<Record<string, string | number | null>>

export const seriesKey = (index: number): string => `s${index}`

export const plotRows = (chart: ChartVisual): ReadonlyArray<PlotRow> =>
  chart.labels.map((label, position) => ({
    label,
    position,
    ...Object.fromEntries(
      chart.series.map((series, index) => [seriesKey(index), series.values[position] ?? null]),
    ),
  }))

export const dottedPoints = (values: ReadonlyArray<number | null>): ReadonlySet<number> => {
  const last = values.findLastIndex((value) => value !== null)
  return new Set(
    values.flatMap((value, index) => {
      if (value === null) return []
      const alone = (values[index - 1] ?? null) === null && (values[index + 1] ?? null) === null
      return index === last || alone ? [index] : []
    }),
  )
}
