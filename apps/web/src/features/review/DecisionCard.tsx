import { cn } from "cn"
import type { ReactNode } from "react"

export type DecisionLayout = "docked" | "inline" | "pane"

const DOT_DELAYS = [0, 150, 300]

export function WaitingDots({ className }: { readonly className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex h-3 items-center gap-[3px]", className)}>
      {DOT_DELAYS.map((delay) => (
        <span
          key={delay}
          className="size-1 rounded-full bg-current opacity-40 motion-safe:animate-hop"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  )
}

export function DecisionCard({
  label,
  prompt,
  kind,
  flag,
  pager,
  title,
  aside,
  children,
  footer,
  layout = "docked",
  danger = false,
  className,
  ...rest
}: {
  readonly label: string
  readonly prompt: string
  readonly kind?: ReactNode
  readonly flag?: ReactNode
  readonly pager?: ReactNode
  readonly title?: ReactNode
  readonly aside?: ReactNode
  readonly children?: ReactNode
  readonly footer: ReactNode
  readonly layout?: DecisionLayout
  readonly danger?: boolean
  readonly className?: string
  readonly "data-change-id"?: string
  readonly "data-confirmation-id"?: string
}) {
  const pane = layout === "pane"
  return (
    <section
      role="alertdialog"
      aria-label={label}
      className={cn(
        "flex flex-col text-card-foreground",
        pane && "min-h-0 flex-1",
        layout === "docked" && "overflow-hidden rounded-2xl border bg-card shadow-xs",
        layout === "docked" && danger && "border-destructive/40",
        className,
      )}
      {...rest}
    >
      <header className="flex shrink-0 flex-col gap-1.5 px-4 pt-3 pb-3">
        <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="font-medium text-foreground">{prompt}</span>
          <WaitingDots className={danger ? "text-destructive" : "text-muted-foreground"} />
          {kind !== undefined && (
            <>
              <span aria-hidden className="text-muted-foreground/50">
                ·
              </span>
              <span className="min-w-0 text-muted-foreground">{kind}</span>
            </>
          )}
          {(flag !== undefined || pager !== undefined) && (
            <div className="ml-auto flex items-center gap-2">
              {flag}
              {pager}
            </div>
          )}
        </div>
        {title !== undefined && (
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">{title}</div>
            {aside !== undefined && <div className="shrink-0">{aside}</div>}
          </div>
        )}
      </header>
      {pane ? <div className="min-h-0 flex-1 overflow-y-auto">{children}</div> : children}
      <footer className="flex shrink-0 flex-col gap-2 border-t px-3 py-2.5">{footer}</footer>
    </section>
  )
}
