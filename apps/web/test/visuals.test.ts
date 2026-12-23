import type { ChartVisual } from "@humanity/contracts"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  axisFormat,
  axisUnit,
  dottedPoints,
  drawsRows,
  labelsColumns,
  plotRows,
  startsAtZero,
} from "@/features/visuals/chart"
import { findRenderer } from "@/features/tools/registry"
import { toolRenderers } from "@/features/tools/renderers"
import { COLOR_THEMES } from "@/lib/colorThemes"
import { contrast, parseColor } from "./contrast.ts"

const chart = (overrides: Partial<ChartVisual> = {}): ChartVisual => ({
  title: "Sizes",
  type: "bar",
  labels: ["a", "b", "c"],
  series: [{ name: "Size", values: [3, 2, 1] }],
  source: "du",
  ...overrides,
})

describe("a chart", () => {
  it("draws bars as rows when their names or their number need the room", () => {
    expect(drawsRows(chart())).toBe(false)
    expect(drawsRows(chart({ labels: ["a", "b", "small packages together"] }))).toBe(true)
    const labels = Array.from({ length: 13 }, (_, index) => `b${index}`)
    const series = [{ name: "Size", values: labels.map(() => 1) }]
    expect(drawsRows(chart({ labels, series }))).toBe(true)
    expect(drawsRows(chart({ labels, series, type: "line" }))).toBe(false)
  })

  it("stands bars on their baseline when some are negative", () => {
    const negative = chart({
      labels: ["a", "b", "a name that is quite long"],
      series: [{ name: "Change", values: [3, -2, 1] }],
    })
    expect(drawsRows(negative)).toBe(false)
    expect(labelsColumns(negative)).toBe(false)
  })

  it("starts bars and areas at zero, and a line only when its values reach near it", () => {
    const line = (values: ReadonlyArray<number>) =>
      chart({ type: "line", series: [{ name: "s", values }] })
    expect(startsAtZero(chart())).toBe(true)
    expect(startsAtZero(line([1890, 900, 412]))).toBe(true)
    expect(startsAtZero(line([120, 124, 121]))).toBe(false)
    expect(startsAtZero(line([-4, 3, 8]))).toBe(false)
  })

  it("marks the last point, and any point no line reaches", () => {
    expect([...dottedPoints([1, 2, 3])]).toEqual([2])
    expect([...dottedPoints([1, null, 5, null, 2, 3, null])]).toEqual([0, 2, 5])
  })

  it("keeps two labels of the same name apart", () => {
    expect(plotRows(chart({ labels: ["a", "a", "b"] }))).toEqual([
      { label: "a", position: 0, s0: 3 },
      { label: "a", position: 1, s0: 2 },
      { label: "b", position: 2, s0: 1 },
    ])
  })

  it("puts a short unit on the axis and a longer one by the title", () => {
    expect(axisUnit(chart({ unit: "%" }))).toBeUndefined()
    expect(axisFormat(chart({ unit: "%" }))(50)).toBe("50%")
    expect(axisUnit(chart({ unit: "ms" }))).toBe("ms")
    expect(axisFormat(chart({ unit: "ms" }))(1200)).toBe("1,200")
    const big = chart({ series: [{ name: "s", values: [12_000, 40_000, 0] }] })
    expect(axisFormat(big)(20_000)).toBe("20K")
  })
})

describe("the chart colours", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const first = [...css.matchAll(/--chart-1:\s*([^;]+);/g)].map(([, value]) => value!)

  it("start with Humanity's blue in both modes", () => {
    const blue = "oklch(0.623 0.188 259.8)"
    expect(first).toEqual([blue, blue])
  })

  it("show that blue on every theme", () => {
    for (const theme of COLOR_THEMES) {
      for (const mode of [theme.light, theme.dark]) {
        const ratio = contrast(parseColor(first[0]!), parseColor(mode.tokens.background))
        expect(ratio, theme.id).toBeGreaterThan(2.9)
      }
    }
  })
})

describe("visual tool calls", () => {
  it("have a renderer of their own, for a sub-agent's and a refused one", () => {
    expect(findRenderer(toolRenderers, "mcp__humanity__show_timeline", {}).name).toBe("Visuals")
    expect(findRenderer(toolRenderers, "mcp__other__show_timeline", {}).name).not.toBe("Visuals")
  })
})
