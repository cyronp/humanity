import { cn } from "cn"
import type { ComponentProps, ReactNode } from "react"
import type { ShelfTone } from "./shelfPlaces.ts"

const TONE: Readonly<Record<ShelfTone, string>> = {
  muted: "",
  warning: "text-warning",
  critical: "text-destructive",
}

export function NowLine({
  icon,
  tone = "muted",
  title,
  detail,
  after,
  label,
  role = "status",
  children,
}: {
  readonly icon: ReactNode
  readonly tone?: ShelfTone
  readonly title?: string | undefined
  readonly detail?: string | undefined
  readonly after?: string | undefined
  readonly label?: string | undefined
  readonly role?: "status" | "group"
  readonly children?: ReactNode
}) {
  return (
    <div
      role={role}
      aria-label={label}
      className="flex min-h-6 min-w-0 items-center gap-x-2 text-2sm text-muted-foreground duration-150 animate-in fade-in-0 @max-lg/now:flex-wrap motion-reduce:animate-none"
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-4 shrink-0 items-center justify-center [&_svg]:size-3.5",
          TONE[tone],
        )}
      >
        {icon}
      </span>
      <p
        className="min-w-0 truncate @max-lg/now:max-w-[calc(100%-1.5rem)]"
        title={[title, detail].filter((part) => part !== undefined).join(" ")}
      >
        {title !== undefined && <span className="font-medium text-foreground">{title}</span>}
        {title !== undefined && detail !== undefined && " "}
        {detail}
      </p>
      {after !== undefined && (
        <>
          <Dot />
          <span className="shrink-0 tabular-nums">{after}</span>
        </>
      )}
      {children !== undefined && (
        <div className="flex shrink-0 items-center gap-x-2 @max-lg/now:basis-full @max-lg/now:flex-wrap @max-lg/now:pl-6 @max-lg/now:[&>span:first-child]:hidden">
          {children}
        </div>
      )}
    </div>
  )
}

function Dot() {
  return (
    <span aria-hidden="true" className="shrink-0 opacity-60">
      ·
    </span>
  )
}

export function NowAction({ className, ...props }: ComponentProps<"button">) {
  return (
    <>
      <Dot />
      <button
        type="button"
        className={cn(
          "shrink-0 cursor-pointer rounded-sm font-medium text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
          className,
        )}
        {...props}
      />
    </>
  )
}
