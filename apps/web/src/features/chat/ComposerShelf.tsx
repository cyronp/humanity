import { cn } from "cn"
import { CircleAlert, X } from "lucide-react"
import type { ReactNode } from "react"
import { IconButton } from "@/components/IconButton"

export type ShelfTone = "muted" | "warning" | "critical"

const TONE: Readonly<Record<ShelfTone, string>> = {
  muted: "text-muted-foreground",
  warning: "text-warning",
  critical: "text-destructive",
}

export const NARROW_HIDDEN = "@max-lg/composer:hidden"

export function ComposerShelf({ children }: { readonly children?: ReactNode }) {
  return (
    <div
      data-slot="composer-shelf"
      className="mx-3 flex flex-col divide-y divide-border/60 rounded-t-[0.875rem] border border-b-0 bg-[color-mix(in_oklab,var(--card)_40%,var(--muted))] empty:hidden dark:bg-[color-mix(in_oklab,var(--card),var(--background))]"
    >
      {children}
    </div>
  )
}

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
  return (
    <div
      role={role}
      aria-label={label}
      className="flex min-h-9 min-w-0 items-center gap-2 py-1 pr-1.5 pl-3 duration-150 animate-in fade-in-0 motion-reduce:animate-none"
    >
      <span className={cn("flex shrink-0 [&_svg:not([class*='size-'])]:size-3.5", TONE[tone])}>
        {icon}
      </span>
      <p
        className={cn(
          "min-w-0 flex-1 text-xs/4.5 text-muted-foreground",
          wrap
            ? "max-h-36 scrollbar-thin overflow-y-auto wrap-anywhere whitespace-pre-wrap"
            : "truncate @max-lg/composer:line-clamp-2 @max-lg/composer:whitespace-normal",
        )}
        title={wrap ? undefined : detail === undefined ? title : `${title} ${detail}`}
      >
        <span className="font-medium text-foreground">{title}</span>
        {detail !== undefined && ` ${detail}`}
      </p>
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
