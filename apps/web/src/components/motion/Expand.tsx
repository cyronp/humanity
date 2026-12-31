import { cn } from "cn"
import type { ReactNode } from "react"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import { Frozen } from "./Frozen.tsx"

export const EXPAND =
  "min-w-0 overflow-clip [overflow-clip-margin:3px] duration-200 ease-out [--radix-accordion-content-height:var(--radix-collapsible-content-height)] data-open:animate-accordion-down data-closed:animate-accordion-up"

export function Expand({
  open,
  rootClassName,
  className,
  children,
}: {
  readonly open: boolean
  readonly rootClassName?: string
  readonly className?: string
  readonly children: ReactNode
}) {
  return (
    <Collapsible open={open} className={cn("min-w-0 has-[>[hidden]]:hidden", rootClassName)}>
      <CollapsibleContent className={cn(EXPAND, className)}>
        <Frozen frozen={!open}>{children}</Frozen>
      </CollapsibleContent>
    </Collapsible>
  )
}
