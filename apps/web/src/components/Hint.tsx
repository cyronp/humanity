import { Slot } from "radix-ui"
import { type ComponentProps, type ReactElement, type ReactNode, useState } from "react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

interface HintProps {
  readonly label: ReactNode
  readonly side?: ComponentProps<typeof TooltipContent>["side"]
  readonly children: ReactElement
}

export function Hint({ label, side, children }: HintProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      {label !== undefined && (
        <TooltipContent side={side} className="wrap-anywhere">
          {label}
        </TooltipContent>
      )}
    </Tooltip>
  )
}

export function LineHint({ children, ...props }: HintProps) {
  const [reached, setReached] = useState(false)
  if (reached) return <Hint {...props}>{children}</Hint>
  return (
    <Slot.Root
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") setReached(true)
      }}
    >
      {children}
    </Slot.Root>
  )
}
