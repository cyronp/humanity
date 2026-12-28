import { cn } from "cn"
import { CircleAlert, X } from "lucide-react"
import type { ReactNode } from "react"
import { IconButton } from "@/components/IconButton"
import { ScrollArea } from "@/components/ui/scroll-area"

export type ShelfTone = "muted" | "warning" | "critical"

const TONE: Readonly<Record<ShelfTone, string>> = {
  muted: "text-muted-foreground",
  warning: "text-warning",
  critical: "text-destructive",
}

export const NARROW_HIDDEN = "@max-lg/composer:hidden"

export function ShelfRow({
  icon,
  tone = "muted",
  title,
  detail,
  wrap = false,
  label,
  role = "status",
  children,
}: {
  readonly icon: ReactNode
  readonly tone?: ShelfTone
  readonly title: string
  readonly detail?: string | undefined
  readonly wrap?: boolean
  readonly label?: string | undefined
  readonly role?: "status" | "alert" | "group"
  readonly children?: ReactNode
}) {
  const text = (
    <>
      <span className="font-medium text-foreground">{title}</span>
      {detail !== undefined && ` ${detail}`}
    </>
  )
  return (
    <div
      role={role}
      aria-label={label}
      className="flex min-h-9 min-w-0 items-center gap-2 py-1 pr-1.5 pl-3.75 duration-150 animate-in fade-in-0 motion-reduce:animate-none"
    >
      <span className={cn("flex shrink-0 [&_svg:not([class*='size-'])]:size-3.5", TONE[tone])}>
        {icon}
      </span>
      {wrap ? (
        <ScrollArea className="min-w-0 flex-1" viewportClassName="max-h-36">
          <p className="text-2sm wrap-anywhere whitespace-pre-wrap text-muted-foreground">{text}</p>
        </ScrollArea>
      ) : (
        <p
          className="min-w-0 flex-1 truncate text-2sm text-muted-foreground @max-lg/composer:line-clamp-2 @max-lg/composer:whitespace-normal"
          title={detail === undefined ? title : `${title} ${detail}`}
        >
          {text}
        </p>
      )}
      {children !== undefined && (
        <div className="flex shrink-0 items-center gap-0.5">{children}</div>
      )}
    </div>
  )
}

export function ShelfError({
  title,
  message,
  onDismiss,
  children,
}: {
  readonly title: string
  readonly message: string | undefined
  readonly onDismiss?: (() => void) | undefined
  readonly children?: ReactNode
}) {
  if (message === undefined) return null
  return (
    <ShelfRow
      role="alert"
      tone="critical"
      icon={<CircleAlert />}
      title={title}
      detail={message}
      wrap
    >
      {children}
      {onDismiss !== undefined && (
        <IconButton
          variant="ghost"
          size="icon-xs"
          label="Dismiss"
          type="button"
          onClick={onDismiss}
        >
          <X />
        </IconButton>
      )}
    </ShelfRow>
  )
}
