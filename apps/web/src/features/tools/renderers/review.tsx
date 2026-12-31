import { plural } from "@humanity/contracts"
import { MessageSquareCheck, MessageSquareText } from "lucide-react"
import { Hint } from "@/components/Hint"
import { Markdown } from "@/features/chat/Markdown"
import { nameOf } from "@/features/diff/FileDiffView"
import { showComment } from "@/features/session/panel/showComment"
import { said, type ToolCallProps, type ToolRenderer } from "../registry.ts"
import {
  COMMENT_TOOL,
  commentsIn,
  leftCount,
  RESOLVE_TOOL,
  resolvedCount,
} from "../reviewComments.ts"
import { DetailSection, Line, OutputText } from "./common.tsx"

const VERB = {
  doing: "Commenting on",
  done: "Commented on",
  asked: "Tried to comment on",
}

function Summary({ toolName, input, call, state }: ToolCallProps) {
  const output = call?.output?.content
  if (toolName === RESOLVE_TOOL) {
    const resolved = resolvedCount(output)
    return (
      <Line verb={resolved === 0 ? "Went over its comments" : "Resolved"}>
        {resolved === 0 ? undefined : <span>{plural(resolved, "comment")}</span>}
      </Line>
    )
  }
  const comments = commentsIn(input)
  const lines = state === "succeeded" ? leftCount(output) || comments.length : comments.length
  const files = [...new Set(comments.map((comment) => nameOf(comment.path)))]
  return (
    <Line verb={said(state, VERB)}>
      <span className="shrink-0">{plural(lines, "line")}</span>
      <span className="truncate text-muted-foreground">
        {files.length <= 2 ? files.join(", ") : `in ${files.length} files`}
      </span>
    </Line>
  )
}

function Detail({ toolName, input, call, state }: ToolCallProps) {
  const output = call?.output
  const comments = toolName === COMMENT_TOOL ? commentsIn(input) : []
  const left = output?.content ?? ""
  const refused = left.includes("Not left:") || left.startsWith("No comment")
  return (
    <div className="flex flex-col gap-3">
      {comments.map((comment, index) => {
        const place = `${comment.path}:${comment.line}`
        return (
          <div key={index} className="flex min-w-0 flex-col items-start gap-1">
            <Hint label="Show it on the changes">
              <button
                type="button"
                className="max-w-full truncate rounded-sm font-mono text-xs text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none"
                disabled={state !== "succeeded"}
                onClick={() => showComment(call?.sessionId, comment)}
              >
                {place}
              </button>
            </Hint>
            <Markdown text={comment.body} size="note" />
          </div>
        )
      })}
      {output != null && (comments.length === 0 || refused) && (
        <DetailSection label="Result">
          <OutputText text={output.content} error={output.isError} />
        </DetailSection>
      )}
    </div>
  )
}

export const reviewRenderer: ToolRenderer = {
  name: "Review comments",
  match: (toolName) => toolName === COMMENT_TOOL || toolName === RESOLVE_TOOL,
  Icon: ({ toolName }) =>
    toolName === RESOLVE_TOOL ? <MessageSquareCheck /> : <MessageSquareText />,
  Summary,
  Detail,
}
