import { type ChartVisual, formatValue } from "@humanity/contracts"
import { cn } from "cn"
import { lazy, Suspense } from "react"
import { drawsRows, maxValue, seriesColor } from "./chart.ts"

const ChartPlot = lazy(() => import("./ChartPlot.tsx"))

export function ChartView({ chart }: { readonly chart: ChartVisual }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {chart.series.length > 1 && <Legend chart={chart} />}
      {drawsRows(chart) ? (
        <BarRows chart={chart} />
      ) : (
        <Suspense fallback={<div className="h-56" />}>
          <ChartPlot chart={chart} />
        </Suspense>
      )}
    </div>
  )
}

function Legend({ chart: { series, type } }: { readonly chart: ChartVisual }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {series.map((each, index) => (
        <li key={each.name} className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn(
              "shrink-0",
              type === "line" ? "h-0.5 w-3 rounded-full" : "size-2.5 rounded-xs",
            )}
            style={{ background: seriesColor(index) }}
          />
          <span className="truncate">{each.name}</span>
        </li>
      ))}
    </ul>
  )
}

function BarRows({ chart }: { readonly chart: ChartVisual }) {
  const { labels, series, unit } = chart
  const max = maxValue(chart)
  return (
    <ul className="grid grid-cols-[fit-content(45%)_minmax(0,1fr)] gap-y-2 text-2sm">
      {labels.map((label, position) => (
        <li key={position} className="col-span-2 grid grid-cols-subgrid items-center">
          <span className="min-w-0 truncate pr-3 text-muted-foreground" title={label}>
            {label}
          </span>
          <span className="flex min-w-0 flex-col gap-0.5 border-l border-input py-0.5">
            {series.map((each, index) => {
              const value = each.values[position]
              return (
                <span key={each.name} className="flex h-4 min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-full shrink-0 rounded-r"
                    style={{
                      background: seriesColor(index),
                      width: `calc((100% - 6rem) * ${max === 0 || value == null ? 0 : value / max})`,
                      minWidth: value == null || value === 0 ? undefined : "2px",
                    }}
                  />
                  {series.length > 1 && <span className="sr-only">{each.name}</span>}
                  <span className="shrink-0 text-xs font-medium tabular-nums">
                    {value == null ? "–" : formatValue(value, unit)}
                  </span>
                </span>
              )
            })}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function ChartTable({ chart: { labels, series, unit } }: { readonly chart: ChartVisual }) {
  return (
    <table className="w-full text-2sm">
      <thead className="sticky top-0 bg-background">
        <tr>
          <th className="border-b py-1.5 pr-3" />
          {series.map((each) => (
            <th
              key={each.name}
              scope="col"
              className="border-b py-1.5 pl-4 text-right font-medium text-muted-foreground"
            >
              {each.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y">
        {labels.map((label, position) => (
          <tr key={position}>
            <th scope="row" className="py-1.5 pr-3 text-left font-normal">
              {label}
            </th>
            {series.map((each) => {
              const value = each.values[position]
              return (
                <td key={each.name} className="py-1.5 pl-4 text-right tabular-nums">
                  {value == null ? "–" : formatValue(value, unit)}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
