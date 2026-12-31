import { cn } from "cn"
import { CircleAlert, X } from "lucide-react"
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
} from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { type ShelfPlace, type ShelfTone, type ShelfUrgency, topPlace } from "./shelfPlaces.ts"
import { Expand } from "@/components/motion/Expand"

const TONE: Readonly<Record<ShelfTone, string>> = {
  muted: "text-muted-foreground",
  warning: "text-warning",
  critical: "text-destructive",
}

const TAB: Readonly<Record<ShelfTone, string>> = {
  muted: "border-border/65 bg-[color-mix(in_oklab,var(--popover)_55%,var(--background))]",
  warning: "border-warning/26 bg-[color-mix(in_oklab,var(--warning)_9%,var(--background))]",
  critical:
    "border-destructive/26 bg-[color-mix(in_oklab,var(--destructive)_9%,var(--background))]",
}

export const NARROW_HIDDEN = "@max-lg/composer:hidden"

interface ShelfState {
  readonly top: string | undefined
  readonly others: number
  readonly open: boolean
  readonly toggle: () => void
  readonly join: (place: ShelfPlace) => () => void
}

const ShelfContext = createContext<ShelfState | null>(null)

export function Shelf({
  className,
  children,
}: {
  readonly className?: string
  readonly children: ReactNode
}) {
  const [places, setPlaces] = useState<ReadonlyArray<ShelfPlace>>([])
  const [open, setOpen] = useState(false)
  const join = useCallback((place: ShelfPlace) => {
    setPlaces((current) => [...current, place])
    return () => setPlaces((current) => current.filter((each) => each !== place))
  }, [])
  if (open && places.length < 2) setOpen(false)
  const top = topPlace(places)
  const topId = top?.id
  const others = Math.max(0, places.length - 1)
  const state = useMemo(
    (): ShelfState => ({
      top: topId,
      others,
      open,
      toggle: () => setOpen((current) => !current),
      join,
    }),
    [topId, others, open, join],
  )
  return (
    <ShelfContext value={state}>
      <div
        data-slot="composer-tab"
        className={cn(
          "mx-4.5 -mb-px flex min-w-0 flex-col overflow-hidden rounded-t-xl border border-b-0 animate-in fade-in-0 slide-in-from-bottom-3 ease-out transition-colors duration-150 empty:hidden **:data-[slot=button]:rounded-full motion-reduce:transition-none",
          TAB[top?.tone ?? "muted"],
          className,
        )}
      >
        {children}
      </div>
    </ShelfContext>
  )
}

export function ShelfSlot({
  urgency,
  tone = "muted",
  children,
}: {
  readonly urgency: ShelfUrgency
  readonly tone?: ShelfTone
  readonly children: (more: ReactNode) => ReactNode
}) {
  const id = useId()
  const shelf = useContext(ShelfContext)
  const join = shelf?.join
  useLayoutEffect(() => join?.({ id, urgency, tone }), [join, id, urgency, tone])
  if (shelf === null) return children(null)
  const first = shelf.top === id
  return (
    <Expand open={first || shelf.open} rootClassName={cn(first && "order-last")}>
      <div className={cn("min-w-0", !first && "border-b border-border/60")}>
        {children(
          first && shelf.others > 0 ? (
            <Button
              type="button"
              variant="muted"
              size="xs"
              aria-expanded={shelf.open}
              onClick={shelf.toggle}
            >
              {shelf.open ? "Less" : `${shelf.others} more`}
            </Button>
          ) : null,
        )}
      </div>
    </Expand>
  )
}

export function ShelfRow({
  icon,
  tone = "muted",
  urgency = "note",
  title,
  detail,
  wrap = false,
  label,
  role = "status",
  children,
}: {
  readonly icon: ReactNode
  readonly tone?: ShelfTone
  readonly urgency?: ShelfUrgency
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
    <ShelfSlot urgency={urgency} tone={tone}>
      {(more) => (
        <div
          role={role}
          aria-label={label}
          className="flex min-h-9 min-w-0 items-center gap-2 py-1 pr-1.5 pl-3 duration-150 animate-in fade-in-0 motion-reduce:animate-none"
        >
          <span className={cn("flex shrink-0 [&_svg:not([class*='size-'])]:size-3.5", TONE[tone])}>
            {icon}
          </span>
          {wrap ? (
            <ScrollArea className="min-w-0 flex-1" viewportClassName="max-h-36">
              <p className="text-2sm wrap-anywhere whitespace-pre-wrap text-muted-foreground">
                {text}
              </p>
            </ScrollArea>
          ) : (
            <p
              className="min-w-0 flex-1 truncate text-2sm text-muted-foreground @max-lg/composer:line-clamp-2 @max-lg/composer:whitespace-normal"
              title={detail === undefined ? title : `${title} ${detail}`}
            >
              {text}
            </p>
          )}
          {(children !== undefined || more !== null) && (
            <div className="flex shrink-0 items-center gap-0.5">
              {children}
              {more}
            </div>
          )}
        </div>
      )}
    </ShelfSlot>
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
      urgency="failed"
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
