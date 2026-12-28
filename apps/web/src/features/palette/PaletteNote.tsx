import { cn } from "cn"
import type { ReactNode } from "react"

export function PaletteNote({
  children,
  className,
}: {
  readonly children: ReactNode
  readonly className?: string
}) {
  return (
    <p
      className={cn(
        "flex items-center gap-2 px-2.5 py-2 text-2sm wrap-anywhere text-muted-foreground",
        className,
      )}
    >
      {children}
    </p>
  )
}
