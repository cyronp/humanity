import { plural } from "@humanity/contracts"
import { MessageSquareText } from "lucide-react"
import { NowAction } from "@/features/chat/NowLine"

export function ReviewNote({
  comments,
  stale,
  onAdd,
  onDiscard,
}: {
  readonly comments: number
  readonly stale: number
  readonly onAdd?: (() => void) | undefined
  readonly onDiscard: () => void
}) {
  if (comments === 0) return null
  return (
    <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-2 border-b border-border/60 py-1.5 pr-2 pl-3.5 text-2sm text-muted-foreground">
      <span className="flex size-4 shrink-0 items-center justify-center">
        <MessageSquareText aria-hidden="true" className="size-3.5" />
      </span>
      <span className="text-foreground">{plural(comments, "comment")} for the agent</span>
      {onAdd !== undefined && <NowAction onClick={onAdd}>Add to my message</NowAction>}
      <NowAction onClick={onDiscard}>Discard</NowAction>
      {stale > 0 && (
        <span className="basis-full pl-6">
          {stale} on {stale === 1 ? "a line" : "lines"} no longer in the diff
        </span>
      )}
    </div>
  )
}
