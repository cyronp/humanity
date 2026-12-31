import { type Visual, visualText } from "@humanity/contracts"
import { ChartNoAxesColumn, Table2 } from "lucide-react"
import { memo, useId, useState } from "react"
import { CopyButton } from "@/components/CopyButton"
import { IconButton } from "@/components/IconButton"
import { ScrollArea } from "@/components/ui/scroll-area"
import { axisUnit, drawsRows } from "./chart.ts"
import { ChartTable, ChartView } from "./ChartView.tsx"
import { ComparisonView } from "./ComparisonView.tsx"
import { PageView } from "./PageView.tsx"
import { NumbersView } from "./NumbersView.tsx"
import { TimelineView } from "./TimelineView.tsx"

export const VisualCard = memo(function VisualCard({ visual }: { readonly visual: Visual }) {
  const titleId = useId()
  const [asTable, setAsTable] = useState(false)
  const { title, source } = visual.data
  const chart = visual.tool === "show_chart" ? visual.data : undefined
  const unit = chart === undefined || asTable || drawsRows(chart) ? undefined : axisUnit(chart)
  return (
    <figure
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col gap-4 border p-4 smooth-16 text-foreground"
    >
      <figcaption className="flex min-w-0 items-start gap-1">
        <span id={titleId} className="min-w-0 flex-1 text-sm font-medium text-balance">
          {title}
          {unit !== undefined && (
            <span className="font-normal text-muted-foreground"> in {unit}</span>
          )}
        </span>
        <span className="-my-0.5 -mr-1 flex shrink-0 items-center gap-0.5">
          {chart !== undefined && (
            <IconButton
              variant="muted"
              size="icon-xs"
              label={asTable ? "Show the chart" : "Show the numbers"}
              onClick={() => setAsTable(!asTable)}
            >
              {asTable ? <ChartNoAxesColumn /> : <Table2 />}
            </IconButton>
          )}
          <CopyButton text={visualText(visual)} label="Copy as text" />
        </span>
      </figcaption>
      {chart !== undefined && asTable ? (
        <ScrollArea viewportClassName="max-h-96">
          <ChartTable chart={chart} />
        </ScrollArea>
      ) : (
        <VisualBody visual={visual} />
      )}
      {source != null && (
        <p className="text-xs wrap-break-word text-muted-foreground">Source: {source}</p>
      )}
    </figure>
  )
})

function VisualBody({ visual }: { readonly visual: Visual }) {
  switch (visual.tool) {
    case "show_chart":
      return <ChartView chart={visual.data} />
    case "show_numbers":
      return <NumbersView visual={visual.data} />
    case "show_comparison":
      return <ComparisonView visual={visual.data} />
    case "show_timeline":
      return <TimelineView visual={visual.data} />
    case "show_page":
      return <PageView page={visual.data} />
  }
}
