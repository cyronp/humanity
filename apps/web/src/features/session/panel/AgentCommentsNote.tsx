import { type AgentComment, plural } from "@humanity/contracts"
import { X } from "lucide-react"
import { IconButton } from "@/components/IconButton"
import { NowAction } from "@/features/chat/NowLine"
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
    <div className="flex min-h-9 shrink-0 items-center gap-2 border-b border-border/60 pr-2 pl-3.5 text-2sm text-muted-foreground">
      <span className="flex size-4 shrink-0 items-center justify-center">
        <ProviderIcon provider={first.provider} className="size-3.5" />
      </span>
      <span className="truncate text-foreground" title={`From ${authorsOf(comments)}`}>
        {plural(comments.length, "comment")}
      </span>
      <NowAction onClick={onShow}>{comments.length === 1 ? "Show" : "Next"}</NowAction>
      {onFixAll !== undefined && (
        <NowAction title="Adds them to your message" onClick={onFixAll}>
          {comments.length === 1 ? "Fix it" : "Fix all"}
        </NowAction>
      )}
      <IconButton
        variant="muted"
        size="icon-xs"
        label="Dismiss the comments"
        className="ml-auto"
        onClick={onDismissAll}
      >
        <X />
      </IconButton>
    </div>
  )
}
