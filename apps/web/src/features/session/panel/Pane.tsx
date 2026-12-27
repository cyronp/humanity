import { cn } from "cn"
import type { ComponentProps } from "react"

export function PaneHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex h-10 shrink-0 items-center gap-1 pr-1.5 pl-3.5 text-2sm **:data-[slot=button]:rounded-[10px]",
        className,
      )}
      {...props}
    />
  )
}

export function PaneWell({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-t border-(--frame)",
        className,
      )}
      {...props}
    />
  )
}

export function PaneFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex min-h-11 shrink-0 items-center gap-2 border-t border-(--frame) py-1.5 pr-1.5 pl-3.5 **:data-[slot=button]:h-8 **:data-[slot=button]:rounded-full **:data-[slot=button]:px-3",
        className,
      )}
      {...props}
    />
  )
}
