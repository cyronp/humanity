import { isNoProject, type Session } from "@humanity/contracts"
import { Brain } from "lucide-react"
import { IconButton } from "@/components/IconButton"
import { useChatThread } from "@/features/chat/RichLinks"
import { titleFrom } from "@/features/memory/memories"
import { ToolOffer } from "@/features/workflow/ToolOffer"
import { useTool } from "@/features/workflow/useWorkflow"
import { closeKeep, type KeepRequest, openKeep, useOpenKeep } from "./atoms.ts"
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

const keepOf = (thread: Session, messageId: string, text: string): KeepRequest => ({
  projectId: thread.projectId,
  text,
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

/** Offers project memory under a message that reads like a rule. */
export function RuleOffer({
  messageId,
  text,
}: {
  readonly messageId: string
  readonly text: string
}) {
  const thread = useChatThread()
  if (thread === null || isNoProject(thread.projectId)) return null
  return (
    <ToolOffer
      tool="memory"
      icon={<Brain />}
      action="Keep it"
      onTurnedOn={() => openKeep(messageId, { ...keepOf(thread, messageId, text), kind: "rule" })}
      className="ml-auto w-fit max-w-[85%]"
    >
      Should every agent of this project know this?
    </ToolOffer>
  )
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
      ...keepOf(thread, messageId, text),
      text: picked,
      ...(kinds.includes(likely) ? { kind: likely } : {}),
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
