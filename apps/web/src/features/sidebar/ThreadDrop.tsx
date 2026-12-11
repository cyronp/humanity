import { cn } from "cn"
import type { ReactNode } from "react"
import { type DropTarget, useDropTarget } from "./threadDrag.ts"

const OVER = "bg-sidebar-accent/60 outline-1 outline-sidebar-ring outline-dashed"

export function DropArea({
  target,
  className,
  children,
}: {
  readonly target: DropTarget
  readonly className?: string
  readonly children: ReactNode
}) {
  const drop = useDropTarget(target)
  return (
    <div {...drop.props} className={cn("rounded-md", drop.over && OVER, className)}>
      {children}
    </div>
  )
}

export function DropZone({
  target,
  label,
}: {
  readonly target: DropTarget
  readonly label: string
}) {
  const drop = useDropTarget(target)
  if (!drop.accepts) return null
  return (
    <div
      {...drop.props}
      className={cn(
        "my-1 flex h-9 items-center justify-center rounded-md border border-dashed border-sidebar-border px-2 text-xs text-muted-foreground",
        drop.over && "border-sidebar-ring bg-sidebar-accent text-foreground",
      )}
    >
      {label}
    </div>
  )
}
