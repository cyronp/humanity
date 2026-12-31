import type { ReactNode } from "react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export function LinkHover({
  card,
  children,
}: {
  readonly card: ReactNode
  readonly children: ReactNode
}) {
  return (
    <Tooltip delayDuration={250}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent
        side="top"
        align="start"
        collisionPadding={8}
        className="flex w-80 max-w-[calc(100vw-1rem)] flex-col items-stretch gap-1.5 p-3 whitespace-normal"
      >
        {card}
      </TooltipContent>
    </Tooltip>
  )
}
