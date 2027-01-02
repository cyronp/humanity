import {
  describeDialogAnswer,
  describePreviewAct,
  type DialogAnswer,
  isScreenshotName,
  type LocalServer,
  PREVIEW_ACT_TOOL,
  PREVIEW_DEVICES,
  PREVIEW_EVALUATE_TOOL,
  PREVIEW_NAVIGATE_TOOL,
  PREVIEW_SCREENSHOT_PREFIX,
  PreviewAct,
  type PreviewAgentAction,
  PreviewAppearance,
  type PreviewToolName,
  previewTarget,
  type SessionId,
  type TerminalInfo,
  terminalLabel,
  VIEWPORT_LIMITS,
} from "@humanity/contracts"
import { Effect, type FileSystem, Option, Schema } from "effect"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import { Script } from "node:vm"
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
const EVALUATE_TIMEOUT = "20 seconds"
const SCREENSHOT_TIMEOUT = "30 seconds"
const DEFAULT_WAIT_SECONDS = 10
const MAX_WAIT_SECONDS = 60

const ALWAYS_LOAD = { "anthropic/alwaysLoad": true } as const

const dialogArguments = {
  dialog: {
    type: "string",
    enum: ["accept", "dismiss"],
    description: "How to answer a confirm, alert or prompt this opens. `dismiss` if left out.",
  },
  dialog_text: { type: "string", description: "What to answer a prompt with." },
}

const selectorArgument = {
  type: "string",
  description:
    "A semantic ref from preview_inspect (preferred, e.g. `@e3`) or a CSS selector (`#checkout button`).",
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
      "Opens a local address (localhost, 127.0.0.1, [::1]) in this thread's Browser, the one the human sees beside the chat, and waits for it to load. Pass `url` or a local `port` (with optional `path`). Opening a server this thread's terminals started runs at once; any other address is a command the human may be asked about first. Humanity's own ports are refused.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "The address, such as `localhost:5173/reports`." },
        port: {
          type: "integer",
          minimum: 1,
          maximum: 65535,
          description: "Local dev-server port.",
        },
        path: { type: "string", description: "Optional path when using `port`, e.g. `/settings`." },
      },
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
  {
    name: "preview_act",
    title: "Use the page",
    description:
      "Acts on the local page the Browser shows, as a person would: `click`, `hover` or `scroll` to an element, `type` text in a field (replacing what it holds), `select` an option, or `press` a key (`Enter`, `Escape`, `ArrowDown`). Take the selector from preview_inspect. Then check the result with preview_wait_for or preview_screenshot. A dialog it opens (confirm, alert, prompt) is answered as `dialog` says, and its message comes back to you. Needs the desktop app.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["click", "hover", "type", "select", "press", "scroll"] },
        selector: { ...selectorArgument, description: "Needed by all but `press`." },
        text: { type: "string", description: "What to type, or the option to select." },
        key: { type: "string", description: "The key to press." },
        ...dialogArguments,
      },
      required: ["action"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "preview_evaluate",
    title: "Run JavaScript in the page",
    description:
      "Runs JavaScript in the local page the Browser shows and returns what it gives back, for what preview_inspect and preview_act can't do: reading the app's state or storage, calling a function, measuring. `script` is the body of an async function: `return` a JSON value to read it. Needs the desktop app.",
    inputSchema: {
      type: "object",
      properties: {
        script: { type: "string", description: "Such as `return localStorage.length`." },
        ...dialogArguments,
      },
      required: ["script"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "preview_wait_for",
    title: "Wait for the page",
    description:
      "Waits until the page the Browser shows has a visible element matching `selector`, or the `text`; with `gone: true`, until it no longer has it. Needs the desktop app.",
    inputSchema: {
      type: "object",
      properties: {
        selector: selectorArgument,
        text: { type: "string" },
        gone: { type: "boolean" },
        timeout_seconds: {
          type: "integer",
          minimum: 1,
          maximum: 60,
          description: "10 if left out.",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "preview_resize",
    title: "Resize the page, or show it light or dark",
    description:
      "Shows the page at another size: a `device`, or a `width` and `height` in pixels. `appearance` shows it in light or dark mode (`prefers-color-scheme`), at the size it has; `system` undoes that. With nothing, the page fills the Browser again.",
    inputSchema: {
      type: "object",
      properties: {
        device: { type: "string", enum: PREVIEW_DEVICES.map((device) => device.id) },
        landscape: { type: "boolean" },
        width: { type: "integer", minimum: VIEWPORT_LIMITS.min, maximum: VIEWPORT_LIMITS.max },
        height: { type: "integer", minimum: VIEWPORT_LIMITS.min, maximum: VIEWPORT_LIMITS.max },
        appearance: { type: "string", enum: ["light", "dark", "system"] },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "preview_record",
    title: "Record the page",
    description:
      "Records a video of the page the Browser shows, to show the human how something moves or works: `start`, use the page, then `stop`, which gives the file's path. It stops by itself after two minutes. Needs the desktop app.",
    inputSchema: {
      type: "object",
      properties: { action: { type: "string", enum: ["start", "stop"] } },
      required: ["action"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
]

const NavigateArgs = Schema.Struct({
  url: Schema.optional(Schema.String),
  port: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 }))),
  path: Schema.optional(Schema.String),
})
const IssuesArgs = Schema.Struct({
  since: Schema.optional(Schema.Int),
  kind: Schema.optional(Schema.Literals(["all", "console", "network"])),
  clear: Schema.optional(Schema.Boolean),
})
const ScreenshotArgs = Schema.Struct({
  selector: Schema.optional(Schema.String),
  full_page: Schema.optional(Schema.Boolean),
})
const WaitArgs = Schema.Struct({
  selector: Schema.optional(Schema.String),
  text: Schema.optional(Schema.String),
  gone: Schema.optional(Schema.Boolean),
  timeout_seconds: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_WAIT_SECONDS })),
  ),
})
const ResizeArgs = Schema.Struct({
  device: Schema.optional(Schema.String),
  landscape: Schema.optional(Schema.Boolean),
  width: Schema.optional(Schema.Int),
  height: Schema.optional(Schema.Int),
  appearance: Schema.optional(PreviewAppearance),
})
const DialogArgs = Schema.Struct({
  dialog: Schema.optional(Schema.Literals(["accept", "dismiss"])),
  dialog_text: Schema.optional(Schema.String),
})
const EvaluateArgs = Schema.Struct({ script: Schema.NonEmptyString })
const RecordArgs = Schema.Struct({ action: Schema.Literals(["start", "stop"]) })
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

const dialogAnswer = (args: typeof DialogArgs.Type): DialogAnswer => ({
  accept: args.dialog === "accept" || (args.dialog === undefined && args.dialog_text !== undefined),
  text: args.dialog_text ?? null,
})

/** Compiles the script without running it, so a typo costs no question to the human. */
export const syntaxErrorOf = (script: string): string | undefined => {
  try {
    void new Script(`(async () => {\n${script}\n})`)
    return undefined
  } catch (cause) {
    return cause instanceof Error ? cause.message : String(cause)
  }
}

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
      const { url: rawUrl, port: rawPort, path: rawPath } = decoded.value
      const resolvedUrl =
        rawUrl !== undefined && rawUrl.trim() !== ""
          ? rawUrl
          : rawPort !== undefined
            ? `http://localhost:${rawPort}${rawPath === undefined ? "" : rawPath.startsWith("/") ? rawPath : `/${rawPath}`}`
            : undefined
      if (resolvedUrl === undefined) return invalid("preview_navigate")
      const target = previewTarget(resolvedUrl, deps.ownPorts)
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

  const act = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = decode(PreviewAct, args)
      if (Option.isNone(decoded)) return invalid("preview_act")
      const answers = decode(DialogArgs, args)
      if (Option.isNone(answers)) return invalid("preview_act")
      const wanted = decoded.value
      const dialog = dialogAnswer(answers.value)
      const decision = yield* deps.decide({
        toolName: PREVIEW_ACT_TOOL,
        input: {
          ...wanted,
          ...answers.value,
          description: dialog.accept
            ? `${describePreviewAct(wanted)}, and ${describeDialogAnswer(dialog)}`
            : describePreviewAct(wanted),
        },
        toolUseId: toolUseId ?? `preview-${randomUUID()}`,
      })
      if (decision.behavior === "deny") return fail(`Nothing was done. ${decision.message}`)
      const reply = yield* ask({ _tag: "Act", act: wanted, dialog }, READ_TIMEOUT)
      return "isError" in reply ? reply : ok(reply.text)
    })

  const evaluate = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = decode(EvaluateArgs, args)
      const answers = decode(DialogArgs, args)
      if (Option.isNone(decoded) || Option.isNone(answers)) return invalid("preview_evaluate")
      const { script } = decoded.value
      const wrong = syntaxErrorOf(script)
      if (wrong !== undefined) return fail(`Nothing was run. The script does not parse: ${wrong}`)
      const dialog = dialogAnswer(answers.value)
      const decision = yield* deps.decide({
        toolName: PREVIEW_EVALUATE_TOOL,
        input: {
          script,
          ...answers.value,
          ...(dialog.accept && {
            description: `It will ${describeDialogAnswer(dialog)}.`,
          }),
        },
        toolUseId: toolUseId ?? `preview-${randomUUID()}`,
      })
      if (decision.behavior === "deny") return fail(`Nothing was run. ${decision.message}`)
      const reply = yield* ask({ _tag: "Evaluate", script, dialog }, EVALUATE_TIMEOUT)
      return "isError" in reply ? reply : ok(reply.text)
    })

  const waitFor = (args: unknown) =>
    Effect.gen(function* () {
      const decoded = decode(WaitArgs, args)
      if (Option.isNone(decoded)) return invalid("preview_wait_for")
      const { selector, text, gone = false, timeout_seconds } = decoded.value
      if ((selector ?? "") === "" && (text ?? "") === "") {
        return fail("Pass a selector or a text to wait for.")
      }
      const seconds = timeout_seconds ?? DEFAULT_WAIT_SECONDS
      const reply = yield* ask(
        {
          _tag: "WaitFor",
          selector: selector || null,
          text: text || null,
          gone,
          timeoutMs: seconds * 1000,
        },
        `${seconds + 5} seconds`,
      )
      return "isError" in reply ? reply : ok(reply.text)
    })

  const resize = (args: unknown) =>
    Effect.gen(function* () {
      const decoded = decode(ResizeArgs, args)
      if (Option.isNone(decoded)) return invalid("preview_resize")
      const { device, landscape = false, width, height, appearance } = decoded.value
      if (device !== undefined && !PREVIEW_DEVICES.some((each) => each.id === device)) {
        return fail(
          `No device "${device}". Those it knows: ${PREVIEW_DEVICES.map((each) => each.id).join(", ")}.`,
        )
      }
      if ((width === undefined) !== (height === undefined)) {
        return fail("Pass width and height together.")
      }
      const reply = yield* ask(
        {
          _tag: "Resize",
          device: device ?? null,
          landscape,
          width: width ?? null,
          height: height ?? null,
          appearance: appearance ?? null,
        },
        READ_TIMEOUT,
      )
      return "isError" in reply ? reply : ok(reply.text)
    })

  const record = (args: unknown) =>
    Effect.gen(function* () {
      const decoded = decode(RecordArgs, args)
      if (Option.isNone(decoded)) return invalid("preview_record")
      const reply = yield* ask(
        { _tag: "Record", on: decoded.value.action === "start" },
        SCREENSHOT_TIMEOUT,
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
      case "preview_act":
        return act(args, toolUseId)
      case "preview_evaluate":
        return evaluate(args, toolUseId)
      case "preview_wait_for":
        return waitFor(args)
      case "preview_resize":
        return resize(args)
      case "preview_record":
        return record(args)
    }
  }
}
