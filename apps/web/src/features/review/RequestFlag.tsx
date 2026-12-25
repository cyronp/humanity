import { cn } from "cn"
import { KeyRound, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

function Flag({
  icon: Icon,
  why,
  className,
  children,
}: {
  readonly icon: LucideIcon
  readonly why: string
  readonly className?: string
  readonly children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className={cn(
            "flex h-5 max-w-60 min-w-0 items-center gap-1.5 rounded-sm text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          <Icon className="size-3 shrink-0" />
          <span className="min-w-0 truncate">{children}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{why}</TooltipContent>
    </Tooltip>
  )
}

export function AsksAlwaysFlag({
  icon,
  why,
  children = "Asks in every mode",
}: {
  readonly icon: LucideIcon
  readonly why: string
  readonly children?: ReactNode
}) {
  return (
    <Flag icon={icon} why={why}>
      {children}
    </Flag>
  )
}

export function SecretsFlag({ count }: { readonly count: number }) {
  return (
    <Flag icon={KeyRound} why="Asks in every mode, Auto included." className="text-destructive">
      {count === 1 ? "1 possible secret" : `${count} possible secrets`}
    </Flag>
  )
}
