import { cn } from "cn"
import type { ComponentProps } from "react"

export function PaneHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex h-10 shrink-0 items-center gap-1 pr-1.5 pl-3 text-2sm **:data-[slot=button]:rounded-[10px]",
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
        "well relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden smooth-15",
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
        "flex min-h-9 shrink-0 items-center gap-2 pl-3 **:data-[slot=button]:h-9 **:data-[slot=button]:only:rounded-[15px]",
        className,
      )}
      {...props}
    />
  )
}
