import { isNoProject } from "@humanity/contracts"
import { countChanges } from "@humanity/diff"
import { cn } from "cn"
import { FilePlus, FileText, Pencil } from "lucide-react"
import { useMemo } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { OpenInBrowserButton } from "@/features/browser/OpenInBrowserButton"
import { useChatThread } from "@/features/chat/RichLinks"
import { ChangeCount } from "@/features/diff/FileDiffView"
import { HunkView } from "@/features/diff/HunkView"
import { requestGitView } from "@/features/session/panel/gitViewRequest"
import { languageForPath } from "@/lib/highlighter"
import { CodeBlock } from "../CodeBlock.tsx"
import { changeOf, snippetHunks } from "../edits.ts"
import { parseReadOutput, readRange, shortPath, stringField } from "../inputs.ts"
import { said, type ToolCallProps, type ToolRenderer } from "../registry.ts"
import { Line, OutputText, Path } from "./common.tsx"

const filePath = (props: ToolCallProps) =>
  shortPath(stringField(props.input, "file_path") ?? "", props.worktreePath)

function OpenFile(props: ToolCallProps) {
  const path = stringField(props.input, "file_path")
  const call = props.call
  if (path === undefined || call?.output == null || call.output.isError) return null
  return <OpenInBrowserButton sessionId={call.sessionId} path={path} labeled />
}

const readOffset = (input: unknown): number | undefined => {
  if (typeof input !== "object" || input === null) return undefined
  const offset = (input as Record<string, unknown>)["offset"]
  return typeof offset === "number" && offset >= 1 ? Math.floor(offset) : undefined
}

export const readRenderer: ToolRenderer = {
  name: "Read",
  match: (toolName) => toolName === "Read",
  Icon: () => <FileText />,
  Summary: (props) => {
    const range = readRange(props.input)
    return (
      <Line verb={said(props.state, { doing: "Reading", done: "Read", asked: "Read" })}>
        <Path path={filePath(props)} line={readOffset(props.input)} />
        {range !== undefined && (
          <span className="shrink-0 text-xs text-muted-foreground">{range}</span>
        )}
      </Line>
    )
  },
  Detail: (props) => {
    const output = props.call?.output
    if (output == null) return <p className="text-muted-foreground">Reading…</p>
    if (output.isError) return <OutputText text={output.content} error />
    const { firstLine, lines } = parseReadOutput(output.content)
    return (
      <div className="flex flex-col items-start gap-2">
        <OpenFile {...props} />
        <CodeBlock
          code={lines.join("\n")}
          language={languageForPath(filePath(props))}
          firstLine={firstLine}
          maxLines={200}
          className="max-h-96 w-full"
        />
      </div>
    )
  },
}

const useHunks = ({ toolName, input, approval }: ToolCallProps) =>
  useMemo(() => {
    const change = changeOf(approval)
    return change === undefined
      ? { hunks: snippetHunks({ toolName, input, approval }), exact: false }
      : { hunks: change.hunks, exact: true }
  }, [toolName, input, approval])

const VERDICT_STYLE = {
  approved: "border-success/60",
  rejected: "border-destructive/60",
  pending: "",
} as const

const creates = ({ toolName, approval }: ToolCallProps) =>
  toolName === "Write" && changeOf(approval)?.kind !== "modify"

const CREATE = { doing: "Creating", done: "Created", asked: "Create" }
const EDIT = { doing: "Editing", done: "Edited", asked: "Edit" }

export const editRenderer: ToolRenderer = {
  name: "Edit/Write",
  match: (toolName) => toolName === "Edit" || toolName === "Write",
  Icon: (props) => (creates(props) ? <FilePlus /> : <Pencil />),
  Summary: (props) => {
    const { hunks } = useHunks(props)
    return (
      <Line verb={said(props.state, creates(props) ? CREATE : EDIT)}>
        <Path path={filePath(props)} />
        {hunks !== undefined && <ChangeCount {...countChanges(hunks)} />}
      </Line>
    )
  },
  Detail: (props) => {
    const { hunks, exact } = useHunks(props)
    const thread = useChatThread()
    const path = filePath(props)
    if (hunks === undefined) {
      return (
        <div className="flex flex-col items-start gap-2">
          <OpenFile {...props} />
          <CodeBlock
            code={stringField(props.input, "content") ?? ""}
            language={languageForPath(path)}
            firstLine={1}
            maxLines={200}
            className="max-h-96 w-full"
          />
        </div>
      )
    }
    return (
      <div className="flex flex-col gap-2">
        <OpenFile {...props} />
        {!exact && (
          <p className="text-muted-foreground">
            The replaced snippet only; line numbers are relative to it.
          </p>
        )}
        {changeOf(props.approval)?.comment !== undefined && (
          <p>
            <span className="text-muted-foreground">You told the agent: </span>
            {changeOf(props.approval)?.comment}
          </p>
        )}
        {hunks.map((hunk) => {
          const status = "status" in hunk ? hunk.status : "pending"
          const comment = "comment" in hunk ? hunk.comment : undefined
          return (
            <HunkView
              key={hunk.index}
              hunk={hunk}
              filePath={path}
              className={cn(exact && VERDICT_STYLE[status])}
              actions={
                exact && status !== "pending" ? (
                  <Badge variant={status === "approved" ? "secondary" : "destructive"}>
                    {status}
                  </Badge>
                ) : undefined
              }
              footer={
                comment === undefined ? undefined : (
                  <p className="border-t px-3 py-1.5 text-xs">
                    <span className="text-muted-foreground">Comment: </span>
                    {comment}
                  </p>
                )
              }
            />
          )
        })}
        {props.call?.output?.isError === true && (
          <OutputText text={props.call.output.content} error />
        )}
        {props.state === "succeeded" && !isNoProject(thread?.projectId) && (
          <Button
            variant="muted"
            size="xs"
            className="self-end"
            onClick={() => requestGitView(props.call?.sessionId, "changes")}
          >
            Open in the Dock
          </Button>
        )}
      </div>
    )
  },
}
