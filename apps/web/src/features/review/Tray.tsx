import { cn } from "cn"
import type { ComponentProps, ReactNode } from "react"
import { Kbd } from "@/components/ui/kbd"
import { Shelf } from "@/features/chat/ComposerShelf"
import { useIsActivePane } from "@/lib/activePane"

export const TRAY_SURFACE = "tray rounded-2xl border border-border/65 bg-popover"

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
    <div className="flex min-w-0 flex-col">
      {shelf !== undefined && <Shelf className="mx-7">{shelf}</Shelf>}
      <div
        data-slot="tray"
        className={cn(
          TRAY_SURFACE,
          "flex flex-col overflow-hidden supports-backdrop-filter:bg-popover/80 supports-backdrop-filter:backdrop-blur-xl",
          className,
        )}
      >
        {children}
      </div>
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
    <div className={cn("flex min-h-10 w-full items-start gap-3 py-2.5 pr-3 pl-4.5", className)}>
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
  return (
    <div
      className={cn(
        "min-w-0 overflow-hidden border-y border-border/60 first:border-t-0 last:border-b-0",
        className,
      )}
      {...props}
    />
  )
}

export function TrayFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-wrap items-center gap-1 p-2", className)} {...props} />
}
