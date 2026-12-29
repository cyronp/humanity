import { cn } from "cn"
import type { ReactNode } from "react"

/** A small picture of what a setting does. Decoration only: the words beside it say the same. */
export function Picture({
  className,
  children,
}: {
  readonly className?: string
  readonly children: ReactNode
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-24 flex-col justify-center overflow-hidden px-4 text-[11px] leading-4 text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Bar({ className }: { readonly className?: string }) {
  return <span className={cn("block h-1.5 rounded-full bg-foreground/12", className)} />
}

export function Line({
  icon,
  children,
}: {
  readonly icon: ReactNode
  readonly children: ReactNode
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 [&_svg]:size-3 [&_svg]:shrink-0">
      {icon}
      <span className="truncate">{children}</span>
    </span>
  )
}
