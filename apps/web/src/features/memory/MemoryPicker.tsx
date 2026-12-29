import type { MemorySelection, MemorySelectionState } from "@humanity/contracts"
import { cn } from "cn"
import { useId } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { formatTokens } from "@/features/session/usage"

const WHY_NOT: Partial<Record<MemorySelectionState, string>> = {
  over_limit: "Over the size limit",
  provider: "Not shared with this agent",
}

/** The approved entries a thread would get. Unticking one leaves it out of this thread only. */
export function MemoryPicker({
  selection,
  onToggle,
  disabled = false,
}: {
  readonly selection: MemorySelection
  readonly onToggle: (memoryId: string, excluded: boolean) => void
  readonly disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground tabular-nums">
        ~{formatTokens(selection.tokens)} of {formatTokens(selection.limitTokens)} tokens at most
      </p>
      {selection.entries.map(({ memory, state }) => {
        const why = WHY_NOT[state]
        return (
          <div key={memory.id} className="flex items-start gap-2.5">
            <Checkbox
              id={`${id}-${memory.id}`}
              className="mt-0.5"
              checked={state === "included"}
              disabled={disabled || why !== undefined}
              onCheckedChange={(checked) => onToggle(memory.id, checked !== true)}
            />
            <label
              htmlFor={`${id}-${memory.id}`}
              className={cn(
                "min-w-0 flex-1 text-2sm wrap-anywhere",
                state !== "included" && "text-muted-foreground",
              )}
            >
              {memory.statement}
              {why !== undefined && <span className="block text-xs">{why}</span>}
            </label>
          </div>
        )
      })}
    </div>
  )
}
