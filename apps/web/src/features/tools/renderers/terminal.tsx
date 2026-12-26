import {
  parseMcpToolName,
  HUMANITY_MCP_SERVER,
  isTerminalToolName,
  localUrls,
} from "@humanity/contracts"
import { Globe, RotateCcw, SquareTerminal } from "lucide-react"
import { requestPreview } from "@/features/browser/browser"
import { Button } from "@/components/ui/button"
import { usePaneOwner } from "@/features/layout/pane"
import { showTerminal } from "@/features/terminal/showTerminal"
import { TerminalOutput } from "../CodeBlock.tsx"
import { stringField } from "../inputs.ts"
import { said, type ToolCallProps, type ToolRenderer } from "../registry.ts"
import { DetailSection, Line, Mono } from "./common.tsx"
import { CommandPanel } from "./shell.tsx"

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

const RESTART = { doing: "Restarting", done: "Restarted", asked: "Restart" }
const TYPE = { doing: "Typing into", done: "Typed into", asked: "Type into" }
const OPEN = { doing: "Opening", done: "Opened", asked: "Open" }
const CLOSE = { doing: "Closing", done: "Closed", asked: "Close" }

function Summary(props: ToolCallProps) {
  const { toolName, input, state } = props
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
      return <Line verb={`${said(state, RESTART)} terminal ${terminal}`} />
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
        <Line verb={`${said(state, TYPE)} ${terminal}`}>
          <Mono>{typed(input)}</Mono>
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
        <Line verb={`${said(state, OPEN)} a terminal`}>
          {stringField(input, "title") !== undefined && (
            <span className="shrink-0">{stringField(input, "title")}</span>
          )}
          {command !== undefined && <Mono>{command}</Mono>}
        </Line>
      )
    }
    case "terminal_close":
      return <Line verb={`${said(state, CLOSE)} terminal ${terminal}`} />
    default:
      return <Line verb={toolName} />
  }
}

const servedUrls = (text: string | undefined): ReadonlyArray<string> =>
  text === undefined ? [] : [...new Set(localUrls(text))]

const openUrl = (owner: string | undefined, url: string) => {
  if (!requestPreview(owner, url, { explicit: true }))
    window.open(url, "_blank", "noopener,noreferrer")
}

function Detail(props: ToolCallProps) {
  const { toolName, input, call } = props
  const owner = usePaneOwner()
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
      {command !== undefined && <CommandPanel command={command} />}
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
              <Button key={url} size="xs" variant="outline" onClick={() => openUrl(owner, url)}>
                <Globe />
                {url}
              </Button>
            ))}
          </div>
        </DetailSection>
      )}
      {owner !== undefined && terminal !== undefined && tool !== "terminal_close" && (
        <div>
          <Button size="xs" variant="outline" onClick={() => showTerminal(owner, terminal)}>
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
  Icon: ({ toolName }) =>
    toolOf(toolName) === "terminal_restart" ? <RotateCcw /> : <SquareTerminal />,
  Summary,
  Detail,
}
