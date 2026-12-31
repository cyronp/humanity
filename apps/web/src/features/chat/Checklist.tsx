import type { Todo, TodoStatus } from "@humanity/contracts"
import { cn } from "cn"
import { Circle, CircleCheck, CircleDot, type LucideIcon } from "lucide-react"
import { Swap } from "@/components/motion/Swap"

const MARK: Readonly<
  Record<TodoStatus, { readonly icon: LucideIcon; readonly tone: string; readonly label: string }>
> = {
  completed: { icon: CircleCheck, tone: "text-success", label: "Done" },
  in_progress: { icon: CircleDot, tone: "text-foreground", label: "Now" },
  pending: { icon: Circle, tone: "text-muted-foreground/60", label: "Next" },
}

export function Checklist({
  items,
  className,
}: {
  readonly items: ReadonlyArray<Todo>
  readonly className?: string
}) {
  return (
    <ul aria-label="Plan" className={cn("flex min-w-0 flex-col", className)}>
      {items.map((item) => {
        const { icon: Icon, tone, label } = MARK[item.status]
        return (
          <li key={item.id} className="flex min-w-0 items-start gap-2 py-1">
            <span className="flex h-lh shrink-0 items-center">
              <Swap id={item.status}>
                <Icon aria-hidden="true" className={cn("size-3.5", tone)} />
              </Swap>
              <span className="sr-only">{label}:</span>
            </span>
            <span
              className={cn(
                "min-w-0 wrap-anywhere transition-colors duration-200",
                item.status === "in_progress" ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {item.text}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
