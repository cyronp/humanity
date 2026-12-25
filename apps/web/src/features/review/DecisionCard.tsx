import { cn } from "cn"
import type { ReactNode } from "react"
import { Tray, TrayHeader, TrayWell } from "./Tray.tsx"

export type DecisionLayout = "docked" | "inline" | "pane"

export function DecisionCard({
  label,
  prompt,
  detail,
  flag,
  pager,
  shelf,
  children,
  footer,
  layout = "docked",
  ...rest
}: {
  readonly label: string
  readonly prompt: string
  readonly detail?: ReactNode
  readonly flag?: ReactNode
  readonly pager?: ReactNode
  readonly shelf?: ReactNode
  readonly children: ReactNode
  readonly footer: ReactNode
  readonly layout?: DecisionLayout
  readonly "data-change-id"?: string
  readonly "data-confirmation-id"?: string
}) {
  const pane = layout === "pane"
  const header = (
    <TrayHeader title={prompt} detail={detail} className={cn(pane && "shrink-0 px-4 py-3")}>
      {(flag !== undefined || pager !== undefined) && (
        <div className="flex shrink-0 items-center gap-2">
          {flag}
          {pager}
        </div>
      )}
    </TrayHeader>
  )
  if (pane) {
    return (
      <section
        role="alertdialog"
        aria-label={label}
        className="flex min-h-0 flex-1 flex-col"
        {...rest}
      >
        {header}
        <div className="min-h-0 flex-1 overflow-y-auto border-y scrollbar-thin">{children}</div>
        <div className="shrink-0 p-1">{footer}</div>
      </section>
    )
  }
  return (
    <Tray shelf={shelf} className={cn(layout === "inline" && "m-2")}>
      <section role="alertdialog" aria-label={label} className="flex min-w-0 flex-col" {...rest}>
        {header}
        <TrayWell>
          <div className="max-h-[min(20rem,40svh)] overflow-y-auto scrollbar-thin">{children}</div>
        </TrayWell>
        {footer}
      </section>
    </Tray>
  )
}
