import {
  isScreenshotName,
  type LocalServer,
  PREVIEW_NAVIGATE_TOOL,
  PREVIEW_SCREENSHOT_PREFIX,
  type PreviewAgentAction,
  type PreviewToolName,
  previewTarget,
  type SessionId,
  type TerminalInfo,
  terminalLabel,
} from "@humanity/contracts"
import { Effect, type FileSystem, Option, Schema } from "effect"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import type { PermissionDecision, ToolPermissionRequest } from "../agent/AgentRunner.ts"
import type { TerminalService } from "../terminal/TerminalService.ts"
import type { PreviewBridge } from "./PreviewBridge.ts"
import type { PreviewService } from "./PreviewService.ts"

export interface PreviewReply {
  readonly text: string
  readonly isError: boolean
  readonly image?: { readonly data: string; readonly mimeType: string }
}

const ok = (text: string): PreviewReply => ({ text, isError: false })
const fail = (text: string): PreviewReply => ({ text, isError: true })

export const MAX_SCREENSHOTS_PER_THREAD = 20

const NAVIGATE_TIMEOUT = "20 seconds"
const READ_TIMEOUT = "10 seconds"
const SCREENSHOT_TIMEOUT = "30 seconds"

const ALWAYS_LOAD = { "anthropic/alwaysLoad": true } as const

const selectorArgument = {
  type: "string",
  description: "A CSS selector, matched in the page the Browser shows (`#checkout button`).",
}

export const PREVIEW_TOOL_DEFINITIONS = [
  {
    name: "preview_list_servers",
    title: "List local servers",
    description:
      "Lists the local HTTP servers running on this machine: address, port, process and, when one of this thread's terminals started it, that terminal. Use it to find the address of the dev server before preview_navigate.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: ALWAYS_LOAD,
  },
  {
    name: "preview_navigate",
    title: "Open a page in the Browser",
    description:
      "Opens a local address (localhost, 127.0.0.1, [::1]) in this thread's Browser, the one the human sees beside the chat, and waits for it to load. Opening a server this thread's terminals started runs at once; any other address is a command the human may be asked about first. Humanity's own ports are refused.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "The address, such as `localhost:5173/reports`." },
      },
      required: ["url"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    _meta: ALWAYS_LOAD,
  },
  {
    name: "preview_console_errors",
    title: "Read the page's errors",
    description:
      "Returns the console errors and failed network requests (status 400 and up, or no response) of the page the Browser shows, oldest first, each with a number. Pass `since` with the last number you read to get only newer ones, `kind` to keep one sort, and `clear: true` to empty the list after reading it. Needs the desktop app.",
    inputSchema: {
      type: "object",
      properties: {
        since: { type: "integer", minimum: 0, description: "Only issues after this number." },
        kind: { type: "string", enum: ["all", "console", "network"] },
        clear: { type: "boolean" },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: ALWAYS_LOAD,
  },
  {
    name: "preview_screenshot",
    title: "Screenshot the page",
    description:
      "Captures the page the Browser shows, as the human sees it, and returns the image. By default the visible part; `selector` captures one element, `full_page: true` the whole page (up to 8,000 pixels tall). Use it to check what you changed looks right. Needs the desktop app.",
    inputSchema: {
      type: "object",
      properties: {
        selector: selectorArgument,
        full_page: { type: "boolean" },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: ALWAYS_LOAD,
  },
  {
    name: "preview_inspect",
    title: "Inspect the page",
    description:
      "Reads the page the Browser shows. With `selector`: the elements it matches (up to 20), each with its text, attributes, size and place on screen, main computed styles and, in a React app in development, its component and source file. Without: the page's title, headings, and the visible links, buttons and fields with their labels. Needs the desktop app.",
    inputSchema: {
      type: "object",
      properties: { selector: selectorArgument },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: ALWAYS_LOAD,
  },
]

const NavigateArgs = Schema.Struct({ url: Schema.String })
const IssuesArgs = Schema.Struct({
  since: Schema.optional(Schema.Int),
  kind: Schema.optional(Schema.Literals(["all", "console", "network"])),
  clear: Schema.optional(Schema.Boolean),
})
const ScreenshotArgs = Schema.Struct({
  selector: Schema.optional(Schema.String),
  full_page: Schema.optional(Schema.Boolean),
})
const InspectArgs = Schema.Struct({ selector: Schema.optional(Schema.String) })

export interface PreviewToolsDeps {
  readonly sessionId: SessionId
  readonly bridge: PreviewBridge["Service"]
  readonly preview: Pick<PreviewService["Service"], "scan">
  readonly terminals: Pick<TerminalService["Service"], "list">
  readonly fs: FileSystem.FileSystem
  readonly screenshotsDir: string
  readonly ownPorts: ReadonlySet<number>
  readonly decide: (request: ToolPermissionRequest) => Effect.Effect<PermissionDecision>
  readonly now?: () => Date
}

export const describeServer = (
  server: LocalServer,
  terminals: ReadonlyArray<TerminalInfo>,
): string => {
  const terminal = terminals.find((each) => each.id === server.terminalId)
  const process =
    server.processName === null ? `pid ${server.pid}` : `${server.processName} (pid ${server.pid})`
  const where =
    terminal === undefined
      ? "not started in this thread's terminals"
      : `started in this thread's terminal #${terminal.ordinal} "${terminalLabel(terminal)}"`
  return `${server.url} · port ${server.port} · ${process} · ${where}`
}

const screenshotName = (when: Date) =>
  `${when.toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}.png`

export const makePreviewTools = (deps: PreviewToolsDeps) => {
  const { bridge, sessionId } = deps
  const owner = { _tag: "Session", sessionId } as const
  const now = deps.now ?? (() => new Date())

  const decode = <S extends Schema.Top>(schema: S, args: unknown) =>
    Schema.decodeUnknownOption(schema as never)(args) as Option.Option<S["Type"]>

  const invalid = (tool: string) =>
    fail(`The arguments do not match ${tool}'s input schema; see the tool's description.`)

  const threadTerminals = deps.terminals
    .list(owner)
    .pipe(Effect.orElseSucceed((): ReadonlyArray<TerminalInfo> => []))

  const ask = (action: PreviewAgentAction, timeout: string) =>
    Effect.map(bridge.ask(sessionId, action, timeout as never), (outcome) =>
      outcome._tag === "Refused" ? fail(outcome.reason) : outcome,
    )

  const listServers = Effect.gen(function* () {
    const servers = yield* deps.preview.scan
    const terminals = yield* threadTerminals
    if (servers.length === 0) {
      return ok(
        "No local server is listening. Start the dev server in a terminal (terminal_open), then list again.",
      )
    }
    return ok(servers.map((server) => describeServer(server, terminals)).join("\n"))
  })

  const navigate = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = decode(NavigateArgs, args)
      if (Option.isNone(decoded)) return invalid("preview_navigate")
      const target = previewTarget(decoded.value.url, deps.ownPorts)
      if (target._tag === "Refused") return fail(`Nothing was opened. ${target.reason}`)
      const url = new URL(target.url)
      const port = Number(url.port || (url.protocol === "https:" ? 443 : 80))
      const terminals = yield* threadTerminals
      const servers = yield* deps.preview.scan
      const ours = servers.some(
        (server) =>
          server.port === port && terminals.some((terminal) => terminal.id === server.terminalId),
      )
      if (!ours) {
        const decision = yield* deps.decide({
          toolName: PREVIEW_NAVIGATE_TOOL,
          input: { url: target.url, description: "Open a page in the thread's Browser" },
          toolUseId: toolUseId ?? `preview-${randomUUID()}`,
        })
        if (decision.behavior === "deny") return fail(`Nothing was opened. ${decision.message}`)
      }
      const reply = yield* ask({ _tag: "Navigate", url: target.url }, NAVIGATE_TIMEOUT)
      return "isError" in reply ? reply : ok(reply.text)
    })

  const issues = (args: unknown) =>
    Effect.gen(function* () {
      const decoded = decode(IssuesArgs, args)
      if (Option.isNone(decoded)) return invalid("preview_console_errors")
      const reply = yield* ask(
        {
          _tag: "Issues",
          since: decoded.value.since ?? null,
          kind: decoded.value.kind ?? "all",
          clear: decoded.value.clear ?? false,
        },
        READ_TIMEOUT,
      )
      return "isError" in reply ? reply : ok(reply.text)
    })

  const keepNewest = (dir: string) =>
    Effect.gen(function* () {
      const names = (yield* deps.fs.readDirectory(dir)).filter(isScreenshotName).sort()
      const extra = names.slice(0, Math.max(0, names.length - MAX_SCREENSHOTS_PER_THREAD))
      yield* Effect.forEach(extra, (name) => deps.fs.remove(join(dir, name)), { discard: true })
    }).pipe(Effect.ignore)

  const screenshot = (args: unknown) =>
    Effect.gen(function* () {
      const decoded = decode(ScreenshotArgs, args)
      if (Option.isNone(decoded)) return invalid("preview_screenshot")
      const selector = decoded.value.selector?.trim()
      const reply = yield* ask(
        {
          _tag: "Screenshot",
          selector: selector === undefined || selector === "" ? null : selector,
          fullPage: decoded.value.full_page ?? false,
        },
        SCREENSHOT_TIMEOUT,
      )
      if ("isError" in reply) return reply
      if (reply.png === null) return fail(reply.text)
      const dir = join(deps.screenshotsDir, sessionId)
      const name = screenshotName(now())
      const saved = yield* deps.fs.makeDirectory(dir, { recursive: true }).pipe(
        Effect.andThen(deps.fs.writeFile(join(dir, name), Buffer.from(reply.png, "base64"))),
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      )
      if (saved) yield* keepNewest(dir)
      const where = saved
        ? `${PREVIEW_SCREENSHOT_PREFIX}${name} (${join(dir, name)}).`
        : "The screenshot could not be saved to disk."
      return {
        text: `${reply.text}\n${where}`,
        isError: false,
        image: { data: reply.png, mimeType: "image/png" },
      } satisfies PreviewReply
    })

  const inspect = (args: unknown) =>
    Effect.gen(function* () {
      const decoded = decode(InspectArgs, args)
      if (Option.isNone(decoded)) return invalid("preview_inspect")
      const selector = decoded.value.selector?.trim()
      const reply = yield* ask(
        { _tag: "Inspect", selector: selector === undefined || selector === "" ? null : selector },
        READ_TIMEOUT,
      )
      return "isError" in reply ? reply : ok(reply.text)
    })

  return (
    tool: PreviewToolName,
    args: unknown,
    toolUseId?: string | undefined,
  ): Effect.Effect<PreviewReply> => {
    switch (tool) {
      case "preview_list_servers":
        return listServers
      case "preview_navigate":
        return navigate(args, toolUseId)
      case "preview_console_errors":
        return issues(args)
      case "preview_screenshot":
        return screenshot(args)
      case "preview_inspect":
        return inspect(args)
    }
  }
}
