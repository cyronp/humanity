import type { WorkflowTool } from "@humanity/contracts"
import { cn } from "cn"
import { X } from "lucide-react"
import type { ReactNode } from "react"
import { IconButton } from "@/components/IconButton"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { useToolOffer } from "./useWorkflow.ts"

/** Offers a tool that is off where it would help. Says nothing once it is on, or was refused. */
export function ToolOffer({
  tool,
  icon,
  action = "Turn on",
  onTurnedOn,
  className,
  children,
}: {
  readonly tool: WorkflowTool
  readonly icon: ReactNode
  readonly action?: string
  readonly onTurnedOn?: () => void
  readonly className?: string
  readonly children: ReactNode
}) {
  const { offered, turnOn, decline, pending, error } = useToolOffer(tool)
  if (!offered) return null
  return (
    <div role="note" className={cn("flex flex-col", className)}>
      <div className="flex min-h-9 min-w-0 items-center gap-2 text-2sm text-muted-foreground">
        <span className="flex shrink-0 [&_svg]:size-3.5">{icon}</span>
        <p className="min-w-0 flex-1 py-1">{children}</p>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={pending}
          onClick={() =>
            void turnOn().then((on) => {
              if (on) onTurnedOn?.()
            })
          }
        >
          {action}
        </Button>
        <IconButton
          type="button"
          size="icon-xs"
          variant="ghost"
          label="Don't offer this again"
          onClick={decline}
        >
          <X />
        </IconButton>
      </div>
      {error !== undefined && <InlineError>{error}</InlineError>}
    </div>
  )
}
