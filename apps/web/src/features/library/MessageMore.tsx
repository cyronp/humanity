import { isNoProject } from "@humanity/contracts"
import { Bookmark, BookMarked, Brain, Ellipsis } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useChatThread } from "@/features/chat/RichLinks"
import { decisionDialog, memoryDialog } from "@/features/memory/atoms"
import { statementFrom, titleFrom } from "@/features/memory/memories"
import { useTool } from "@/features/workflow/useWorkflow"
import { bookmarkDialog } from "./atoms.ts"

/** What a message can be kept as. Each opens a form: nothing is saved by the click. */
export function MessageMore({
  messageId,
  text,
  className,
}: {
  readonly messageId: string
  readonly text: string
  readonly className?: string
}) {
  const thread = useChatThread()
  const bookmarks = useTool("library")
  const remembers = useTool("memory")
  if (thread === null || (!bookmarks && !remembers)) return null
  const source = {
    kind: "message" as const,
    sessionId: thread.id,
    messageId,
    label: thread.title.slice(0, 300),
  }
  const selected = () => {
    const picked = window.getSelection()?.toString().trim() ?? ""
    return picked !== "" && text.replace(/\s+/g, " ").includes(picked.replace(/\s+/g, " "))
      ? picked
      : text
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="muted" size="icon-xs" className={className} aria-label="Keep this message">
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {bookmarks && (
          <DropdownMenuItem
            onSelect={() =>
              bookmarkDialog.show({
                sessionId: thread.id,
                kind: "message",
                targetId: messageId,
                messageId,
                title: titleFrom(text) || thread.title,
                note: "",
              })
            }
          >
            <Bookmark />
            Bookmark…
          </DropdownMenuItem>
        )}
        {remembers && (
          <DropdownMenuItem
            onSelect={() =>
              memoryDialog.show({
                projectId: thread.projectId,
                statement: statementFrom(selected()),
                source,
              })
            }
          >
            <Brain />
            Save to memory…
          </DropdownMenuItem>
        )}
        {remembers && !isNoProject(thread.projectId) && (
          <DropdownMenuItem
            onSelect={() =>
              decisionDialog.show({
                projectId: thread.projectId,
                title: titleFrom(selected()),
                source,
              })
            }
          >
            <BookMarked />
            Save as a decision…
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
