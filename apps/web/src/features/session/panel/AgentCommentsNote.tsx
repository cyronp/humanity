import { type AgentComment, plural } from "@humanity/contracts"
import { X } from "lucide-react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { authorsOf } from "@/features/diff/agentComments"
import { ProviderIcon } from "@/features/providers/ProviderIcon"

export function AgentCommentsNote({
  comments,
  onShow,
  onFixAll,
  onDismissAll,
}: {
  readonly comments: ReadonlyArray<AgentComment>
  readonly onShow: () => void
  readonly onFixAll?: (() => void) | undefined
  readonly onDismissAll: () => void
}) {
  const [first] = comments
  if (first === undefined) return null
  return (
    <div className="@container flex min-h-10 shrink-0 items-center gap-2 border-b py-1 pr-1.5 pl-3.5 text-2sm">
      <ProviderIcon provider={first.provider} className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate" title={`From ${authorsOf(comments)}`}>
        {plural(comments.length, "comment")}
        <span className="@max-[22rem]:hidden"> from {authorsOf(comments)}</span>
      </span>
      <div className="flex shrink-0 items-center gap-0.5">
        <Button variant="ghost" size="xs" className="text-foreground" onClick={onShow}>
          {comments.length === 1 ? "Show" : "Next"}
        </Button>
        {onFixAll !== undefined && (
          <Hint label="Adds them to your message">
            <Button variant="ghost" size="xs" className="text-foreground" onClick={onFixAll}>
              {comments.length === 1 ? "Fix it" : "Fix all"}
            </Button>
          </Hint>
        )}
        <Hint label="Dismiss the comments">
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            onClick={onDismissAll}
            aria-label="Dismiss the comments"
          >
            <X />
          </Button>
        </Hint>
      </div>
    </div>
  )
}
