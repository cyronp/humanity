import { cn } from "cn"
import { X } from "lucide-react"
import type { ComponentProps, ReactNode } from "react"
import { IconButton } from "@/components/IconButton"

export const PANE_HEADER =
  "pane-header mr-(--pane-end,0px) ml-(--pane-start,0px) flex h-(--pane-height,2.5rem) shrink-0 items-center gap-1 pr-1.5 pl-3.5 text-2sm **:data-[slot=button]:rounded-[10px]"

export function PaneHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(PANE_HEADER, className)} {...props} />
}

/** The top of a tool that was opened, and can be closed for good. */
export function GuestHeader({
  name,
  onClose,
  children,
}: {
  readonly name: string
  readonly onClose: () => void
  readonly children: ReactNode
}) {
  return (
    <PaneHeader className="pl-2">
      <h2 className="sr-only">{name}</h2>
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto scroll-fade-e scrollbar-none">
        {children}
      </div>
      <IconButton
        variant="ghost"
        size="icon-sm"
        label={`Close ${name.toLowerCase()}`}
        className="shrink-0 text-muted-foreground"
        onClick={onClose}
      >
        <X />
      </IconButton>
    </PaneHeader>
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
