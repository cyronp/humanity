import type { TimelineStatus, TimelineVisual } from "@humanity/contracts"
import { cn } from "cn"
import { Check, TriangleAlert } from "lucide-react"

const STATUS_LABEL: Readonly<Record<TimelineStatus, string>> = {
  done: "Done",
  current: "In progress",
  next: "Not started",
  blocked: "Blocked",
}

export function TimelineView({ visual: { steps } }: { readonly visual: TimelineVisual }) {
  return (
    <ol className="flex min-w-0 flex-col">
      {steps.map((step, index) => {
        const said = step.status === "current" || step.status === "blocked"
        return (
          <li
            key={index}
            className="group/point grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3"
          >
            <span aria-hidden="true" className="flex flex-col items-center">
              <Point status={step.status} />
              <span
                className={cn(
                  "w-0.5 flex-1 group-last/point:hidden",
                  step.status === "done" ? "bg-chart-1" : "bg-border",
                )}
              />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5 pb-4 group-last/point:pb-0">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <span
                  className={cn(
                    "min-w-0 text-sm",
                    step.status === "next" ? "text-muted-foreground" : "font-medium",
                  )}
                >
                  {step.title}
                </span>
                <span
                  className={cn(
                    "text-xs",
                    said ? "" : "sr-only",
                    step.status === "blocked" ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {STATUS_LABEL[step.status]}
                </span>
                {step.when != null && (
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                    {step.when}
                  </span>
                )}
              </div>
              {step.detail != null && (
                <p className="text-2sm text-pretty text-muted-foreground">{step.detail}</p>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

const POINT = "grid size-5 shrink-0 place-items-center rounded-full"

function Point({ status }: { readonly status: TimelineStatus }) {
  switch (status) {
    case "done":
      return (
        <span className={cn(POINT, "bg-chart-1 text-white")}>
          <Check className="size-3" strokeWidth={3} />
        </span>
      )
    case "current":
      return (
        <span className={cn(POINT, "border-2 border-chart-1")}>
          <span className="size-2 rounded-full bg-chart-1" />
        </span>
      )
    case "blocked":
      return (
        <span className={cn(POINT, "bg-destructive/15 text-destructive")}>
          <TriangleAlert className="size-3" />
        </span>
      )
    case "next":
      return <span className={cn(POINT, "border-2 border-input")} />
  }
}
