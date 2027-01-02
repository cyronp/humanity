import { useAtomValue } from "@effect/atom-react"
import {
  HUMANITY_MCP_SERVER,
  isPreviewToolName,
  parseMcpToolName,
  PREVIEW_DEVICES,
  type PreviewToolName,
  screenshotNameIn,
} from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import {
  Braces,
  Camera,
  CircleAlert,
  Clock,
  Globe,
  MousePointerClick,
  Scaling,
  ScanSearch,
  Server,
  Video,
} from "lucide-react"
import { requestPreview } from "@/features/browser/browser"
import { LocalChatImage } from "@/features/chat/ChatImage"
import { localImage } from "@/features/chat/imageGallery"
import { ImagePreview } from "@/features/chat/ImagePreview"
import { screenshotAtom } from "@/features/chat/imageSource"
import { LinkHover } from "@/features/chat/LinkHover"
import { usePaneOwner } from "@/features/layout/pane"
import { TerminalOutput } from "../CodeBlock.tsx"
import { numberField, stringField } from "../inputs.ts"
import { said, type ToolCallProps, type ToolRenderer } from "../registry.ts"
import { Line, Mono } from "./common.tsx"

const toolOf = (toolName: string): PreviewToolName | undefined => {
  const parsed = parseMcpToolName(toolName)
  return parsed?.server === HUMANITY_MCP_SERVER && isPreviewToolName(parsed.tool)
    ? parsed.tool
    : undefined
}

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

function PageLink({ url }: { readonly url: string }) {
  const owner = usePaneOwner()
  return (
    <a
      href={url}
      className="truncate font-mono text-xs text-file-ref underline-offset-2 hover:underline"
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey) return
        if (requestPreview(owner, url, { explicit: true })) event.preventDefault()
      }}
      target="_blank"
      rel="noreferrer"
    >
      {url}
    </a>
  )
}

function Thumbnail({ sessionId, name }: { readonly sessionId: string; readonly name: string }) {
  const result = useAtomValue(screenshotAtom(`${sessionId}/${name}`))
  if (!AsyncResult.isSuccess(result)) {
    return (
      <span
        className={cn(
          "block h-5 w-8 shrink-0 self-center rounded border bg-muted",
          AsyncResult.isFailure(result) ? "" : "animate-pulse",
        )}
      />
    )
  }
  return (
    <LinkHover
      card={
        <ImagePreview
          image={localImage(sessionId, { _tag: "screenshot", name, displayPath: name })}
        />
      }
    >
      <img
        src={`data:image/png;base64,${result.value}`}
        alt="The page the agent captured"
        className="h-5 w-8 shrink-0 self-center rounded border object-cover object-top"
      />
    </LinkHover>
  )
}

function IssueBadges({ lines }: { readonly lines: ReadonlyArray<PageIssueLine> }) {
  const consoles = lines.filter((line) => line.kind === "console").length
  const statuses = lines.flatMap((line) => (line.status === null ? [] : [line.status]))
  return (
    <span className="flex min-w-0 items-center gap-1">
      {consoles > 0 && (
        <span className="shrink-0 rounded bg-destructive/10 px-1 font-mono text-xs text-destructive">
          {consoles} console
        </span>
      )}
      {[...new Set(statuses)].map((status) => (
        <span
          key={status}
          className={cn(
            "shrink-0 rounded px-1 font-mono text-xs",
            status.startsWith("4")
              ? "bg-warning/15 text-warning"
              : "bg-destructive/10 text-destructive",
          )}
        >
          {status}
        </span>
      ))}
    </span>
  )
}

const words = (asked: string, doing: string, done: string) => ({ asked, doing, done })

const ACTED = words("Use the page", "Using the page", "Used the page")

const ACTS: Readonly<
  Record<string, readonly [ReturnType<typeof words>, "text" | "key" | undefined]>
> = {
  click: [words("Click", "Clicking", "Clicked"), undefined],
  hover: [words("Hover over", "Hovering over", "Hovered over"), undefined],
  scroll: [words("Scroll to", "Scrolling to", "Scrolled to"), undefined],
  type: [words("Type", "Typing", "Typed"), "text"],
  select: [words("Choose", "Choosing", "Chose"), "text"],
  press: [words("Press", "Pressing", "Pressed"), "key"],
}

function Summary({ toolName, input, call, state }: ToolCallProps) {
  const output = call?.output?.content ?? ""
  switch (toolOf(toolName)) {
    case "preview_list_servers": {
      const count = serverLinesOf(output).length
      return (
        <Line verb="Listed the local servers">
          {call?.output != null && (
            <span className="text-muted-foreground">· {count === 0 ? "none" : count}</span>
          )}
        </Line>
      )
    }
    case "preview_navigate": {
      const url = stringField(input, "url") ?? ""
      return (
        <Line verb="Opened">
          <PageLink url={/^https?:/.test(url) ? url : `http://${url}`} />
        </Line>
      )
    }
    case "preview_console_errors": {
      const lines = issueLinesOf(output)
      return (
        <Line verb="Read the page's errors">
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
        <Line verb={selector === undefined ? "Took a screenshot" : "Took a screenshot of"}>
          {selector !== undefined && <Mono>{selector}</Mono>}
          {name !== undefined && call !== undefined && (
            <Thumbnail sessionId={call.sessionId} name={name} />
          )}
        </Line>
      )
    }
    case "preview_inspect": {
      const selector = stringField(input, "selector")
      return (
        <Line verb="Inspected">
          <Mono>{selector ?? "the page"}</Mono>
        </Line>
      )
    }
    case "preview_act": {
      const selector = stringField(input, "selector")
      const text = stringField(input, "text")
      const [verb, about] = ACTS[stringField(input, "action") ?? ""] ?? [ACTED, undefined]
      const what = about === "key" ? stringField(input, "key") : about === "text" ? text : undefined
      return (
        <Line verb={said(state, verb)}>
          {what !== undefined && <span className="truncate">{what}</span>}
          {selector !== undefined && what !== undefined && <span className="shrink-0">in</span>}
          {selector !== undefined && <Mono>{selector}</Mono>}
        </Line>
      )
    }
    case "preview_evaluate":
      return (
        <Line
          verb={said(state, words("Run in the page", "Running in the page", "Ran in the page"))}
        >
          <Mono>{stringField(input, "script")?.trim().split("\n")[0] ?? ""}</Mono>
        </Line>
      )
    case "preview_record": {
      const stops = stringField(input, "action") === "stop"
      return (
        <Line
          verb={said(
            state,
            stops
              ? {
                  doing: "Saving the recording",
                  done: "Recorded the page",
                  asked: "Stop recording",
                }
              : {
                  doing: "Starting to record",
                  done: "Started recording the page",
                  asked: "Record the page",
                },
          )}
        />
      )
    }
    case "preview_wait_for":
      return (
        <Line verb={said(state, { doing: "Waiting for", done: "Waited for", asked: "Wait for" })}>
          <Mono>{stringField(input, "text") ?? stringField(input, "selector") ?? "the page"}</Mono>
        </Line>
      )
    case "preview_resize": {
      const width = numberField(input, "width")
      const device = PREVIEW_DEVICES.find((each) => each.id === stringField(input, "device"))
      const appearance = stringField(input, "appearance")
      if (appearance !== undefined && device === undefined && width === undefined) {
        return (
          <Line
            verb={said(
              state,
              words("Show the page in", "Showing the page in", "Showed the page in"),
            )}
          >
            <span className="truncate text-muted-foreground">
              {appearance === "system" ? "the system's appearance" : `${appearance} mode`}
            </span>
          </Line>
        )
      }
      return (
        <Line
          verb={said(state, {
            doing: "Resizing the page",
            done: "Resized the page",
            asked: "Resize the page",
          })}
        >
          <span className="truncate text-muted-foreground">
            {device !== undefined
              ? device.label
              : width === undefined
                ? "to fit"
                : `${width}×${numberField(input, "height") ?? ""}`}
          </span>
        </Line>
      )
    }
    default:
      return <Line verb={toolName} />
  }
}

function Icon({ toolName }: ToolCallProps) {
  switch (toolOf(toolName)) {
    case "preview_list_servers":
      return <Server />
    case "preview_console_errors":
      return <CircleAlert />
    case "preview_screenshot":
      return <Camera />
    case "preview_inspect":
      return <ScanSearch />
    case "preview_act":
      return <MousePointerClick />
    case "preview_evaluate":
      return <Braces />
    case "preview_wait_for":
      return <Clock />
    case "preview_resize":
      return <Scaling />
    case "preview_record":
      return <Video />
    default:
      return <Globe />
  }
}

function Detail({ toolName, input, call }: ToolCallProps) {
  const output = call?.output
  const name = output == null ? undefined : screenshotNameIn(output.content)
  const selector = stringField(input, "selector")?.trim()
  if (output == null || call === undefined) return null
  if (toolOf(toolName) === "preview_screenshot" && name !== undefined && !output.isError) {
    return (
      <LocalChatImage
        sessionId={call.sessionId}
        source={{ _tag: "screenshot", name, displayPath: name }}
        alt={selector ? `Screenshot · ${selector}` : "Screenshot"}
        size="tool"
      />
    )
  }
  return (
    <TerminalOutput
      text={output.content}
      {...(output.isError && { className: "text-destructive" })}
    />
  )
}

export const previewRenderer: ToolRenderer = {
  name: "Browser",
  match: (toolName) => toolOf(toolName) !== undefined,
  Icon,
  Summary,
  Detail,
}
