import { plural } from "@humanity/contracts"
import { cn } from "cn"
import { ChevronRight } from "lucide-react"

export function TeamToggle({
  count,
  open,
  onToggle,
}: {
  readonly count: number
  readonly open: boolean
  readonly onToggle: () => void
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="flex cursor-pointer items-center gap-1 rounded-sm px-2 py-0.5 text-xs text-muted-foreground tabular-nums outline-none hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
    >
      <ChevronRight
        aria-hidden
        className={cn("size-3 transition-transform duration-200", open && "rotate-90")}
      />
      {plural(count, "thread")}
    </button>
  )
}
