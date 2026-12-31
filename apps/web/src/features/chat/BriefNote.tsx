import { cn } from "cn"
import type { ReactNode } from "react"

export const BRIEF_MS = 4000

export function BriefNote({
  children,
  action,
  fades = false,
}: {
  readonly children: string
  readonly action?: ReactNode
  readonly fades?: boolean
}) {
  return (
    <span
      role="status"
      className={cn(
        "mx-auto flex min-w-0 shrink items-center gap-1 text-xs whitespace-nowrap text-muted-foreground",
        fades &&
          "fill-mode-forwards duration-500 [animation-delay:3.4s] animate-out fade-out motion-reduce:animate-none",
      )}
    >
      <span className="truncate" title={children}>
        {children}
      </span>
      {action}
    </span>
  )
}
