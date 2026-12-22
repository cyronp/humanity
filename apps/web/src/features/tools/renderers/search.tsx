import { plural } from "@humanity/contracts"
import { Search } from "lucide-react"
import { resultLines, shortPath, stringField } from "../inputs.ts"
import { said, type ToolCallProps, type ToolRenderer } from "../registry.ts"
import { Line, Mono, OutputText } from "./common.tsx"
import { ScrollArea } from "@/components/ui/scroll-area"

const MAX_RESULTS = 200

function Results({ call, worktreePath }: ToolCallProps) {
  const output = call?.output
  if (output == null) return <p className="text-muted-foreground">Searching…</p>
  if (output.isError) return <OutputText text={output.content} error />
  const results = resultLines(output.content)
  if (results.length === 0) return <p className="text-muted-foreground">No matches.</p>
  return (
    <ScrollArea className="rounded-md border bg-muted/40 font-mono" viewportClassName="max-h-80">
      <ul className="p-2">
        {results.slice(0, MAX_RESULTS).map((line, position) => (
          <li key={position} className="truncate" title={line}>
            {shortPath(line, worktreePath)}
          </li>
        ))}
        {results.length > MAX_RESULTS && (
          <li className="text-muted-foreground">{results.length - MAX_RESULTS} more…</li>
        )}
      </ul>
    </ScrollArea>
  )
}

const count = ({ call }: ToolCallProps) => {
  const output = call?.output
  if (output == null || output.isError) return undefined
  const lines = resultLines(output.content)
  return lines.length === 1 && /^No (files|matches) found/i.test(lines[0] ?? "") ? 0 : lines.length
}

const FIND = { doing: "Looking for", done: "Looked for", asked: "Look for" }
const SEARCH = { doing: "Searching for", done: "Searched for", asked: "Search for" }

export const searchRenderer: ToolRenderer = {
  name: "Glob/Grep",
  match: (toolName) => toolName === "Glob" || toolName === "Grep",
  Icon: () => <Search />,
  Summary: (props) => {
    const { toolName, input, state, worktreePath } = props
    const path = stringField(input, "path")
    const glob = stringField(input, "glob")
    const found = count(props)
    return (
      <Line verb={said(state, toolName === "Glob" ? FIND : SEARCH)}>
        <Mono>{stringField(input, "pattern") ?? ""}</Mono>
        {glob !== undefined && (
          <code className="shrink-0 text-xs text-muted-foreground">{glob}</code>
        )}
        {path !== undefined && (
          <span className="shrink-0 truncate text-muted-foreground">
            in {shortPath(path, worktreePath)}
          </span>
        )}
        {found !== undefined && (
          <span className="shrink-0 text-muted-foreground">· {plural(found, "result")}</span>
        )}
      </Line>
    )
  },
  Detail: Results,
}
