import { cn } from "cn"
import type { ReactNode } from "react"

export function PanelEmpty({
  className,
  children,
}: {
  readonly className?: string
  readonly children: ReactNode
}) {
  return (
    <div className={cn("px-3.5 py-3 text-2sm text-muted-foreground", className)}>{children}</div>
  )
}
