import type { ReactNode } from "react"

export function ReportSection({
  title,
  count,
  actions,
  children,
}: {
  readonly title: string
  readonly count?: string | undefined
  readonly actions?: ReactNode
  readonly children?: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col pb-1.5">
      <div className="flex min-h-9 flex-wrap items-center gap-x-2 pt-1.5 pr-2 pl-3.5">
        <span className="font-medium">{title}</span>
        {count !== undefined && (
          <span role="status" className="text-muted-foreground tabular-nums">
            {count}
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-0.5">{actions}</div>
      </div>
      {children}
    </div>
  )
}
