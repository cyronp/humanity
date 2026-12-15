import {
  parseMcpToolName,
  HUMANITY_MCP_SERVER,
  isTerminalToolName,
  localUrls,
} from "@humanity/contracts"
import { Globe, RotateCcw, SquareTerminal } from "lucide-react"
import { requestPreview } from "@/features/browser/browser"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { showTerminal } from "@/features/terminal/showTerminal"
import { TerminalOutput } from "../CodeBlock.tsx"
import { stringField } from "../inputs.ts"
import type { ToolCallProps, ToolRenderer } from "../registry.ts"
import { DetailSection } from "./common.tsx"

const toolOf = (toolName: string) => {
  const parsed = parseMcpToolName(toolName)
  return parsed?.server === HUMANITY_MCP_SERVER && isTerminalToolName(parsed.tool)
    ? parsed.tool
    : undefined
}

const keysOf = (input: unknown): ReadonlyArray<string> => {
  if (typeof input !== "object" || input === null) return []
  const keys = (input as Record<string, unknown>)["keys"]
  return Array.isArray(keys) ? keys.filter((key): key is string => typeof key === "string") : []
}

const terminalOf = ({ toolName, input, call }: ToolCallProps): string | undefined =>
  stringField(input, "terminal") ??
  (toolOf(toolName) === "terminal_open"
    ? /terminal #(\d+)/.exec(call?.output?.content ?? "")?.[1]
    : undefined)

const label = (terminal: string | undefined) =>
  terminal === undefined ? "a terminal" : `#${terminal.replace(/^#/, "")}`

const typed = (input: unknown) =>
  [stringField(input, "text") ?? "", ...keysOf(input).map((key) => `[${key}]`)]
    .filter((part) => part !== "")
    .join(" ")

const headline = (props: ToolCallProps) => props.call?.output?.content.split("\n")[0]

function Line({
  verb,
  children,
  icon,
}: {
  readonly verb: string
  readonly children?: ReactNode
  readonly icon?: ReactNode
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {icon ?? <SquareTerminal className="size-3.5 shrink-0 text-muted-foreground" />}
      <span className="shrink-0 text-muted-foreground">{verb}</span>
      {children}
    </span>
  )
}

function Summary(props: ToolCallProps) {
  const { toolName, input } = props
  const terminal = label(terminalOf(props))
  switch (toolOf(toolName)) {
    case "terminal_list": {
      const urls = servedUrls(props.call?.output?.content)
      return (
        <Line verb="Listed the terminals">
          {urls.length > 0 && (
            <span className="truncate text-muted-foreground">
              · serving {urls.map((url) => url.replace(/^https?:\/\//, "")).join(", ")}
            </span>
          )}
        </Line>
      )
    }
    case "terminal_restart":
      return (
        <Line
          verb={`Restarted terminal ${terminal}`}
          icon={<RotateCcw className="size-3.5 shrink-0 text-muted-foreground" />}
        />
      )
    case "terminal_read":
      return (
        <Line verb={`Read terminal ${terminal}`}>
          {stringField(input, "view") === "screen" && (
            <span className="text-muted-foreground">(screen)</span>
          )}
        </Line>
      )
    case "terminal_send":
      return (
        <Line verb={`Typed into ${terminal}`}>
          <code className="truncate font-mono">{typed(input)}</code>
        </Line>
      )
    case "terminal_wait": {
      const done = headline(props)
      return (
        <Line verb={`Waited on ${terminal} for ${stringField(input, "for") ?? "it"}`}>
          {done !== undefined && <span className="truncate text-muted-foreground">· {done}</span>}
        </Line>
      )
    }
    case "terminal_open": {
      const command = stringField(input, "command")
      return (
        <Line verb="Opened a terminal">
          {stringField(input, "title") !== undefined && (
            <span className="shrink-0">{stringField(input, "title")}</span>
          )}
          {command !== undefined && (
            <code className="truncate font-mono">
              <span className="text-muted-foreground select-none">$ </span>
              {command}
            </code>
          )}
        </Line>
      )
    }
    case "terminal_close":
      return <Line verb={`Closed terminal ${terminal}`} />
    default:
      return <Line verb={toolName} />
  }
}

const servedUrls = (text: string | undefined): ReadonlyArray<string> =>
  text === undefined ? [] : [...new Set(localUrls(text))]

const openUrl = (url: string) => {
  if (!requestPreview(url, { explicit: true })) window.open(url, "_blank", "noopener,noreferrer")
}

function Detail(props: ToolCallProps) {
  const { toolName, input, call } = props
  const tool = toolOf(toolName)
  const terminal = terminalOf(props)
  const sent = tool === "terminal_send" ? typed(input) : ""
  const command = tool === "terminal_open" ? stringField(input, "command") : undefined
  const output = call?.output
  return (
    <div className="flex flex-col gap-2">
      {sent !== "" && (
        <DetailSection label="Typed">
          <pre className="rounded-md bg-muted p-2 font-mono whitespace-pre-wrap break-all">
            {sent}
            {stringField(input, "text") !== undefined &&
              (input as Record<string, unknown>)["enter"] !== false &&
              " ⏎"}
          </pre>
        </DetailSection>
      )}
      {command !== undefined && (
        <DetailSection label="Command">
          <pre className="rounded-md bg-muted p-2 font-mono whitespace-pre-wrap break-all">
            {command}
          </pre>
        </DetailSection>
      )}
      {tool === "terminal_wait" && stringField(input, "pattern") !== undefined && (
        <DetailSection label="Pattern">
          <code className="font-mono">{stringField(input, "pattern")}</code>
        </DetailSection>
      )}
      {output != null && (
        <DetailSection label={output.isError ? "Error" : "Result"}>
          <TerminalOutput
            text={output.content}
            {...(output.isError ? { className: "border-destructive/40" } : {})}
          />
        </DetailSection>
      )}
      {tool === "terminal_list" && servedUrls(output?.content).length > 0 && (
        <DetailSection label="Serving">
          <div className="flex flex-wrap gap-1.5">
            {servedUrls(output?.content).map((url) => (
              <Button key={url} size="xs" variant="outline" onClick={() => openUrl(url)}>
                <Globe />
                {url}
              </Button>
            ))}
          </div>
        </DetailSection>
      )}
      {terminal !== undefined && tool !== "terminal_close" && (
        <div>
          <Button size="xs" variant="outline" onClick={() => showTerminal(terminal)}>
            <SquareTerminal />
            Show terminal {label(terminal)}
          </Button>
        </div>
      )}
    </div>
  )
}

export const terminalRenderer: ToolRenderer = {
  name: "Terminal",
  match: (toolName) => toolOf(toolName) !== undefined,
  Summary,
  Detail,
}
