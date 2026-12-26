import { cn } from "cn"
import type { ComponentProps, ReactNode } from "react"
import { Kbd } from "@/components/ui/kbd"
import { useIsActivePane } from "@/lib/activePane"

export const TRAY_BUTTON = "h-8 min-h-0 rounded-full px-3 sm:min-h-0"

export function Tray({
  shelf,
  className,
  children,
}: {
  readonly shelf?: ReactNode
  readonly className?: string
  readonly children: ReactNode
}) {
  return (
    <div className={cn("tray flex flex-col border p-1 shadow-sm smooth-25", className)}>
      <div
        data-slot="composer-rows"
        className="flex w-full flex-col divide-y divide-border/60 border-b border-border/60 empty:hidden"
      >
        {shelf}
      </div>
      {children}
    </div>
  )
}

/** What is asked, then what it is about, on the lines they need. Extras stay on the right. */
export function TrayHeader({
  title,
  detail,
  className,
  children,
}: {
  readonly title: ReactNode
  readonly detail?: ReactNode
  readonly className?: string
  readonly children?: ReactNode
}) {
  return (
    <div className={cn("flex min-h-9 w-full items-start gap-3 py-2 pr-2 pl-3.75", className)}>
      <p className="min-w-0 flex-1 text-2sm wrap-anywhere text-muted-foreground">
        <span className="mr-1.5 text-sm font-medium text-foreground">{title}</span>
        {detail}
      </p>
      {children}
    </div>
  )
}

export function TrayKey({ children }: { readonly children: string }) {
  const active = useIsActivePane()
  return (
    <Kbd
      className={cn(
        "h-4 min-w-0 bg-transparent px-0 text-2xs text-current opacity-70",
        !active && "invisible",
      )}
    >
      {children}
    </Kbd>
  )
}

export function TrayWell({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("well min-w-0 overflow-hidden smooth-20", className)} {...props} />
}

export function TrayFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-wrap items-center gap-1 px-1 pt-1.5 pb-1", className)}
      {...props}
    />
  )
}
