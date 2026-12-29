import { isNoProject, type Session } from "@humanity/contracts"
import { Brain } from "lucide-react"
import { IconButton } from "@/components/IconButton"
import { useChatThread } from "@/features/chat/RichLinks"
import { titleFrom } from "@/features/memory/memories"
import { useTool } from "@/features/workflow/useWorkflow"
import { closeKeep, openKeep, useOpenKeep } from "./atoms.ts"
import { type KeepKind, selectedIn } from "./keeping.ts"

/** What something in this thread can be kept as, with the tools that are on. */
export const useKeepKinds = (thread: Session | null): ReadonlyArray<KeepKind> => {
  const remembers = useTool("memory")
  const bookmarks = useTool("library")
  if (thread === null) return []
  return [
    ...(remembers ? (["rule"] as const) : []),
    ...(remembers && !isNoProject(thread.projectId) ? (["decision"] as const) : []),
    ...(bookmarks ? (["bookmark"] as const) : []),
  ]
}

/** Opens the card that keeps a message, or the part of it that is selected. */
export function KeepButton({
  messageId,
  text,
  from,
  className,
}: {
  readonly messageId: string
  readonly text: string
  readonly from: "human" | "agent"
  readonly className?: string
}) {
  const thread = useChatThread()
  const kinds = useKeepKinds(thread)
  const open = useOpenKeep(messageId) !== undefined
  if (thread === null || kinds.length === 0) return null
  const show = () => {
    const picked = selectedIn(text, window.getSelection()?.toString() ?? "")
    // A whole reply is something to find again, not a rule.
    const likely: KeepKind = from === "agent" && picked === text ? "bookmark" : "rule"
    openKeep(messageId, {
      projectId: thread.projectId,
      text: picked,
      ...(kinds.includes(likely) ? { kind: likely } : {}),
      source: {
        kind: "message",
        sessionId: thread.id,
        messageId,
        label: thread.title.slice(0, 300),
      },
      bookmark: {
        sessionId: thread.id,
        kind: "message",
        targetId: messageId,
        messageId,
        title: titleFrom(text) || thread.title,
      },
    })
  }
  return (
    <IconButton
      variant="muted"
      size="icon-xs"
      className={className}
      label="Keep this"
      tooltip="Keep this, or the part you select"
      aria-expanded={open}
      // Else the click drops the selection.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => (open ? closeKeep(messageId) : show())}
    >
      <Brain />
    </IconButton>
  )
}
