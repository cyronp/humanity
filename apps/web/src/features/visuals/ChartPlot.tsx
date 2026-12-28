import { type ChartVisual, formatValue } from "@humanity/contracts"
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  LabelList,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts"
import { type ChartConfig, ChartContainer, ChartTooltip } from "@/components/ui/chart"
import {
  axisFormat,
  dottedPoints,
  hasNegative,
  labelsColumns,
  plotRows,
  seriesColor,
  seriesKey,
  startsAtZero,
} from "./chart.ts"

const CHARACTER = 6.5

const curve = { type: "linear", strokeWidth: 2, connectNulls: false } as const
const still = { isAnimationActive: false } as const

export default function ChartPlot({ chart }: { readonly chart: ChartVisual }) {
  const { series, type, title } = chart
  const format = axisFormat(chart)
  const labeled = labelsColumns(chart)
  const config: ChartConfig = Object.fromEntries(
    series.map((each, index) => [
      seriesKey(index),
      { label: each.name, color: seriesColor(index) },
    ]),
  )
  const Plot = type === "bar" ? BarChart : ComposedChart
  const only = type === "bar" || series.length > 1 ? undefined : series[0]
  const end = only?.values.findLast((value) => value !== null)
  const endLabel = end === undefined || end === null ? undefined : format(end)

  return (
    <ChartContainer config={config} className="aspect-auto h-56">
      <Plot
        data={[...plotRows(chart)]}
        title={title}
        barGap={2}
        barCategoryGap="22%"
        margin={{
          top: labeled ? 20 : 8,
          right: endLabel === undefined ? 8 : 14 + endLabel.length * CHARACTER,
          bottom: 0,
          left: 0,
        }}
      >
        {!labeled && <CartesianGrid vertical={false} />}
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={!hasNegative(chart) && { stroke: "var(--input)" }}
          tickMargin={8}
          minTickGap={24}
          interval={type === "bar" ? 0 : "preserveStartEnd"}
          {...(type === "bar" ? {} : { padding: { left: 8, right: 8 } })}
        />
        <YAxis
          hide={labeled}
          width="auto"
          tickLine={false}
          axisLine={false}
          tickMargin={4}
          tickCount={5}
          tickFormatter={format}
          domain={labeled ? [0, "dataMax"] : [startsAtZero(chart) ? 0 : "auto", "auto"]}
        />
        {hasNegative(chart) && <ReferenceLine y={0} stroke="var(--input)" />}
        <ChartTooltip
          {...still}
          cursor={
            type === "bar" ? { fill: "var(--muted)", stroke: "none" } : { stroke: "var(--input)" }
          }
          content={({ active, payload }) => {
            const position: unknown = payload[0]?.payload?.position
            return active === true && typeof position === "number" ? (
              <PlotTooltip chart={chart} position={position} />
            ) : null
          }}
        />
        {series.map((each, index) => {
          const key = seriesKey(index)
          const color = seriesColor(index)
          const dotted = type === "bar" ? undefined : dottedPoints(each.values)
          const dot = ({
            cx,
            cy,
            index: at,
          }: {
            readonly cx?: number | undefined
            readonly cy?: number | undefined
            readonly index?: number | undefined
          }) =>
            at === undefined || cx === undefined || cy === undefined || !dotted?.has(at) ? (
              <g key={at} />
            ) : (
              <g key={at}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={5}
                  fill={color}
                  stroke="var(--background)"
                  strokeWidth={2}
                />
                {endLabel !== undefined && at === each.values.findLastIndex((v) => v !== null) && (
                  <text
                    x={cx + 11}
                    y={cy}
                    dominantBaseline="central"
                    className="fill-foreground font-medium tabular-nums"
                  >
                    {endLabel}
                  </text>
                )}
              </g>
            )
          const activeDot = { r: 5, fill: color, stroke: "var(--background)", strokeWidth: 2 }
          switch (type) {
            case "bar":
              return (
                <Bar
                  key={key}
                  {...still}
                  dataKey={key}
                  fill={color}
                  maxBarSize={24}
                  radius={[4, 4, 0, 0]}
                >
                  {labeled && (
                    <LabelList
                      dataKey={key}
                      position="top"
                      offset={6}
                      fill="var(--foreground)"
                      className="font-medium tabular-nums"
                      formatter={(value: unknown) =>
                        typeof value === "number" ? format(value) : ""
                      }
                    />
                  )}
                </Bar>
              )
            case "area":
              return (
                <Area
                  key={key}
                  {...still}
                  {...curve}
                  dataKey={key}
                  stroke={color}
                  fill={color}
                  fillOpacity={0.1}
                  dot={dot}
                  activeDot={activeDot}
                />
              )
            case "line":
              return (
                <Line
                  key={key}
                  {...still}
                  {...curve}
                  dataKey={key}
                  stroke={color}
                  dot={dot}
                  activeDot={activeDot}
                />
              )
          }
        })}
      </Plot>
    </ChartContainer>
  )
}

function PlotTooltip({
  chart: { labels, series, unit },
  position,
}: {
  readonly chart: ChartVisual
  readonly position: number
}) {
  return (
    <div className="grid min-w-32 gap-1.5 rounded-xl border bg-popover px-2.5 py-1.5 text-xs shadow-lg">
      <span className="text-muted-foreground">{labels[position]}</span>
      {series.map((each, index) => {
        const value = each.values[position]
        return (
          <span key={each.name} className="flex items-center gap-2">
            <span
              className="h-0.5 w-3 shrink-0 rounded-full"
              style={{ background: seriesColor(index) }}
            />
            <span className="font-medium text-foreground tabular-nums">
              {value == null ? "–" : formatValue(value, unit)}
            </span>
            {series.length > 1 && <span className="text-muted-foreground">{each.name}</span>}
          </span>
        )
      })}
    </div>
  )
}
