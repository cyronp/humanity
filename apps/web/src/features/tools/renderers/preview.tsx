import { useAtomValue } from "@effect/atom-react"
import {
  HUMANITY_MCP_SERVER,
  isPreviewToolName,
  parseMcpToolName,
  type PreviewToolName,
  screenshotNameIn,
  SessionId,
} from "@humanity/contracts"
import { cn } from "cn"
import { Atom, AsyncResult } from "effect/reactivity"
import { Camera, CircleAlert, Globe, ScanSearch, Server } from "lucide-react"
import type { ReactNode } from "react"
import { requestPreview } from "@/features/browser/browser"
import { HumanityClient } from "@/lib/rpc"
import { TerminalOutput } from "../CodeBlock.tsx"
import { stringField } from "../inputs.ts"
import type { ToolCallProps, ToolRenderer } from "../registry.ts"
import { DetailSection } from "./common.tsx"

const toolOf = (toolName: string): PreviewToolName | undefined => {
  const parsed = parseMcpToolName(toolName)
  return parsed?.server === HUMANITY_MCP_SERVER && isPreviewToolName(parsed.tool)
    ? parsed.tool
    : undefined
}

const screenshotAtom = Atom.family((key: string) => {
  const [sessionId = "", name = ""] = key.split("/")
  return HumanityClient.query("Preview.screenshot", {
    sessionId: SessionId.make(sessionId),
    name,
  })
})

export interface PageIssueLine {
  readonly id: string
  readonly kind: "console" | "network"
  readonly status: string | null
  readonly text: string
}

export const issueLinesOf = (output: string): ReadonlyArray<PageIssueLine> =>
  output.split("\n").flatMap((line) => {
    const match = /^#(\d+) \S+ \[(console|network)\] (.*)$/.exec(line)
    if (match === null) return []
    const [, id = "", kind, text = ""] = match
    const status = kind === "network" ? (/ (\d{3}|failed)(?: |$)/.exec(text)?.[1] ?? null) : null
    return [{ id, kind: kind === "network" ? "network" : "console", status, text }]
  })

const serverLinesOf = (output: string) =>
  output
    .split("\n")
    .filter((line) => line.startsWith("http"))
    .map((line) => line.split(" · "))

function Line({
  icon,
  verb,
  children,
}: {
  readonly icon: ReactNode
  readonly verb: string
  readonly children?: ReactNode
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {icon}
      <span className="shrink-0 text-muted-foreground">{verb}</span>
      {children}
    </span>
  )
}

const ICON = "size-3.5 shrink-0 text-muted-foreground"

function PageLink({ url }: { readonly url: string }) {
  return (
    <a
      href={url}
      className="truncate font-mono text-primary underline-offset-2 hover:underline"
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey) return
        if (requestPreview(url, { explicit: true })) event.preventDefault()
      }}
      target="_blank"
      rel="noreferrer"
    >
      {url}
    </a>
  )
}

function Thumbnail({
  sessionId,
  name,
  large,
}: {
  readonly sessionId: string
  readonly name: string
  readonly large?: boolean
}) {
  const result = useAtomValue(screenshotAtom(`${sessionId}/${name}`))
  if (!AsyncResult.isSuccess(result)) {
    return (
      <span
        className={cn(
          "block shrink-0 rounded border bg-muted",
          large === true ? "h-40 w-64" : "h-5 w-8",
          AsyncResult.isFailure(result) ? "" : "animate-pulse",
        )}
      />
    )
  }
  return (
    <img
      src={`data:image/png;base64,${result.value}`}
      alt="The page the agent captured"
      className={cn(
        "shrink-0 rounded border object-cover object-top",
        large === true ? "max-h-80 w-full max-w-xl object-contain" : "h-5 w-8",
      )}
    />
  )
}

function IssueBadges({ lines }: { readonly lines: ReadonlyArray<PageIssueLine> }) {
  const consoles = lines.filter((line) => line.kind === "console").length
  const statuses = lines.flatMap((line) => (line.status === null ? [] : [line.status]))
  return (
    <span className="flex min-w-0 items-center gap-1">
      {consoles > 0 && (
        <span className="shrink-0 rounded bg-destructive/10 px-1 font-mono text-[10px] text-destructive">
          {consoles} console
        </span>
      )}
      {[...new Set(statuses)].map((status) => (
        <span
          key={status}
          className={cn(
            "shrink-0 rounded px-1 font-mono text-[10px]",
            status.startsWith("4")
              ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
              : "bg-destructive/10 text-destructive",
          )}
        >
          {status}
        </span>
      ))}
    </span>
  )
}

function Summary({ toolName, input, call }: ToolCallProps) {
  const output = call?.output?.content ?? ""
  switch (toolOf(toolName)) {
    case "preview_list_servers": {
      const count = serverLinesOf(output).length
      return (
        <Line icon={<Server className={ICON} />} verb="Listed the local servers">
          {call?.output != null && (
            <span className="text-muted-foreground">· {count === 0 ? "none" : count}</span>
          )}
        </Line>
      )
    }
    case "preview_navigate": {
      const url = stringField(input, "url") ?? ""
      return (
        <Line icon={<Globe className={ICON} />} verb="Opened">
          <PageLink url={/^https?:/.test(url) ? url : `http://${url}`} />
        </Line>
      )
    }
    case "preview_console_errors": {
      const lines = issueLinesOf(output)
      return (
        <Line icon={<CircleAlert className={ICON} />} verb="Read the page's errors">
          {call?.output != null &&
            (lines.length === 0 ? (
              <span className="text-muted-foreground">· none</span>
            ) : (
              <IssueBadges lines={lines} />
            ))}
        </Line>
      )
    }
    case "preview_screenshot": {
      const name = screenshotNameIn(output)
      const selector = stringField(input, "selector")
      return (
        <Line
          icon={<Camera className={ICON} />}
          verb={selector === undefined ? "Took a screenshot" : "Took a screenshot of"}
        >
          {selector !== undefined && <code className="truncate font-mono">{selector}</code>}
          {name !== undefined && call !== undefined && (
            <Thumbnail sessionId={call.sessionId} name={name} />
          )}
        </Line>
      )
    }
    case "preview_inspect": {
      const selector = stringField(input, "selector")
      return (
        <Line icon={<ScanSearch className={ICON} />} verb="Inspected">
          <code className="truncate font-mono">{selector ?? "the page"}</code>
        </Line>
      )
    }
    default:
      return <Line icon={<Globe className={ICON} />} verb={toolName} />
  }
}

function Detail({ toolName, call }: ToolCallProps) {
  const output = call?.output
  const name = output == null ? undefined : screenshotNameIn(output.content)
  return (
    <div className="flex flex-col gap-2">
      {toolOf(toolName) === "preview_screenshot" && name !== undefined && call !== undefined && (
        <DetailSection label="Screenshot">
          <Thumbnail sessionId={call.sessionId} name={name} large />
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
    </div>
  )
}

export const previewRenderer: ToolRenderer = {
  name: "Browser",
  match: (toolName) => toolOf(toolName) !== undefined,
  Summary,
  Detail,
}
