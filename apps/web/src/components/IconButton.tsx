import type { ComponentProps, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export function IconButton({
  label,
  tooltip,
  side,
  sideOffset,
  ...props
}: Omit<ComponentProps<typeof Button>, "aria-label" | "title"> & {
  readonly label: string
  readonly tooltip?: ReactNode
  readonly side?: ComponentProps<typeof TooltipContent>["side"]
  readonly sideOffset?: number | undefined
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button aria-label={label} {...props} />
      </TooltipTrigger>
      <TooltipContent side={side} sideOffset={sideOffset}>
        {tooltip ?? label}
      </TooltipContent>
    </Tooltip>
  )
}
