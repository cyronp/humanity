import { plural } from "@humanity/contracts"
import { cn } from "cn"
import { CircleCheck, MessageSquareText } from "lucide-react"
import { Button } from "@/components/ui/button"

export function ReviewNote({
  comments,
  stale,
  finished,
  onAdd,
  onDiscard,
}: {
  readonly comments: number
  readonly stale: number
  readonly finished: boolean
  readonly onAdd?: (() => void) | undefined
  readonly onDiscard: () => void
}) {
  if (comments === 0 && !finished) return null
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b py-1.5 pr-1.5 pl-3.5 text-2sm">
      {finished ? (
        <CircleCheck className="size-4 shrink-0 text-success" />
      ) : (
        <MessageSquareText className="size-4 shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 flex-1 basis-40 py-0.5">
        {finished && <span className="font-medium">You&apos;ve viewed every file. </span>}
        {comments > 0 && (
          <span className={cn("whitespace-nowrap", finished && "text-muted-foreground")}>
            {plural(comments, "comment")} for the agent
          </span>
        )}
        {stale > 0 && (
          <span className="text-muted-foreground">
            {" "}
            · {stale} on line{stale === 1 ? "" : "s"} no longer in the diff
          </span>
        )}
      </span>
      {comments > 0 && (
        <div className="flex items-center gap-1">
          {onAdd !== undefined && (
            <Button
              variant="ghost"
              size="xs"
              className="text-foreground"
              onClick={onAdd}
              title="Put the comments in your message, to edit and send"
            >
              Add to my message
            </Button>
          )}
          <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={onDiscard}>
            Discard
          </Button>
        </div>
      )}
    </div>
  )
}
