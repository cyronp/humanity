import { cn } from "cn"
import { ChevronRight } from "lucide-react"
import { type ReactNode, useState } from "react"
import { PixelLoader } from "@/components/brand/PixelLoader"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"

const ROW =
  "flex min-h-6 w-full min-w-0 items-center gap-2 text-left text-2sm text-muted-foreground"

export function StepRow({
  icon,
  label,
  after,
  running = false,
  failed = false,
  startOpen = false,
  children,
}: {
  readonly icon?: ReactNode
  readonly label: ReactNode
  readonly after?: ReactNode
  readonly running?: boolean
  readonly failed?: boolean
  readonly startOpen?: boolean
  readonly children?: ReactNode
}) {
  const [chosen, setChosen] = useState<boolean>()
  const line = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "flex size-4 shrink-0 items-center justify-center [&_svg]:size-3.5",
          failed && "text-destructive",
        )}
      >
        {running ? <PixelLoader className="text-foreground" /> : icon}
      </span>
      <span className={cn("min-w-0 truncate", running && "shimmer motion-reduce:shimmer-none")}>
        {label}
      </span>
      {after}
    </>
  )
  if (children === undefined) return <div className={ROW}>{line}</div>
  return (
    <Collapsible open={chosen ?? startOpen} onOpenChange={setChosen} className="min-w-0">
      <CollapsibleTrigger
        className={cn(
          ROW,
          "group/step cursor-pointer rounded-md transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
        )}
      >
        {line}
        <ChevronRight
          aria-hidden="true"
          className="-ml-0.5 size-3.5 shrink-0 opacity-0 transition group-hover/step:opacity-70 group-focus-visible/step:opacity-70 group-aria-expanded/step:rotate-90 group-aria-expanded/step:opacity-70 pointer-coarse:opacity-70"
        />
      </CollapsibleTrigger>
      <StepContent className="pt-1 pb-2 pl-[7.5px]">
        <div className="min-w-0 border-l border-input pl-4">{children}</div>
      </StepContent>
    </Collapsible>
  )
}

export function StepContent({
  className,
  children,
}: {
  readonly className?: string
  readonly children: ReactNode
}) {
  return (
    <CollapsibleContent className="min-w-0 overflow-hidden duration-200 [--radix-accordion-content-height:var(--radix-collapsible-content-height)] data-open:animate-accordion-down data-closed:animate-accordion-up">
      <div className={cn("min-w-0 wrap-break-word", className)}>{children}</div>
    </CollapsibleContent>
  )
}
