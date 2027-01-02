import { assert, describe, it } from "@effect/vitest"
import {
  type LocalServer,
  PREVIEW_NAVIGATE_TOOL,
  type PreviewAgentRequest,
  SessionId,
  type TerminalInfo,
  TerminalId,
} from "@humanity/contracts"
import { Effect, FileSystem, Fiber, Stream } from "effect"
import { NodeServices } from "@effect/platform-node"
import { join } from "node:path"
import type { ToolPermissionRequest } from "../src/agent/AgentRunner.ts"
import { answerMcp } from "../src/mcp/HumanityMcp.ts"
import { describeServer, makePreviewTools } from "../src/preview/agentTools.ts"
import { NO_BROWSER_WINDOW, PreviewBridge } from "../src/preview/PreviewBridge.ts"
import { tempDir } from "./helpers.ts"

const sessionId = SessionId.make("s-preview")

const terminal = (id: string, ordinal: number): TerminalInfo =>
  ({
    id: TerminalId.make(id),
    ordinal,
    title: "dev server",
    cwd: "C:/work/acme",
  }) as unknown as TerminalInfo

const server = (port: number, terminalId: string | null): LocalServer => ({
  port,
  url: `http://localhost:${port}/`,
  pid: 4242,
  processName: "node",
  terminalId: terminalId === null ? null : TerminalId.make(terminalId),
})

const PNG = Buffer.from("fake png").toString("base64")

const answerEach = (bridge: PreviewBridge["Service"], seen: Array<PreviewAgentRequest>) =>
  bridge.requests(sessionId).pipe(
    Stream.runForEach((request) => {
      seen.push(request)
      return bridge.reply(
        request.id,
        request.action._tag === "Screenshot"
          ? { _tag: "Done", text: "Captured the visible part, 1280×720.", png: PNG }
          : { _tag: "Done", text: `did ${request.action._tag}`, png: null },
      )
    }),
  )

const setupTools = (options: {
  readonly servers: ReadonlyArray<LocalServer>
  readonly decide?: (request: ToolPermissionRequest) => void
  readonly behavior?: "allow" | "deny"
}) =>
  Effect.gen(function* () {
    const bridge = yield* PreviewBridge
    const fs = yield* FileSystem.FileSystem
    const home = yield* tempDir()
    const tools = makePreviewTools({
      sessionId,
      bridge,
      preview: { scan: Effect.succeed(options.servers) },
      terminals: { list: () => Effect.succeed([terminal("t-1", 1)]) },
      fs,
      screenshotsDir: join(home, "screenshots"),
      ownPorts: new Set([7420, 7421]),
      decide: (request) =>
        Effect.sync(() => {
          options.decide?.(request)
          return options.behavior === "deny"
            ? { behavior: "deny" as const, message: "Not that one." }
            : { behavior: "allow" as const }
        }),
      now: () => new Date("2026-12-14T10:00:00.000Z"),
    })
    return { bridge, fs, home, tools }
  })

const layer = PreviewBridge.layer

describe("preview tools", () => {
  it.live("refuses when no window has the thread open", () =>
    Effect.gen(function* () {
      const { tools } = yield* setupTools({ servers: [] })
      const reply = yield* tools("preview_console_errors", {})
      assert.isTrue(reply.isError)
      assert.strictEqual(reply.text, NO_BROWSER_WINDOW)
    }).pipe(Effect.provide(layer), Effect.provide(NodeServices.layer)),
  )

  it.live("opens a server of this thread's terminals without asking", () =>
    Effect.gen(function* () {
      const asked: Array<ToolPermissionRequest> = []
      const seen: Array<PreviewAgentRequest> = []
      const { bridge, tools } = yield* setupTools({
        servers: [server(5173, "t-1")],
        decide: (request) => asked.push(request),
      })
      const fiber = yield* Effect.forkChild(answerEach(bridge, seen))
      yield* Effect.sleep("20 millis")
      const reply = yield* tools("preview_navigate", { url: "localhost:5173/reports" })
      assert.isFalse(reply.isError)
      assert.strictEqual(asked.length, 0)
      assert.deepStrictEqual(seen[0]?.action, {
        _tag: "Navigate",
        url: "http://localhost:5173/reports",
      })
      yield* Fiber.interrupt(fiber)
    }).pipe(Effect.provide(layer), Effect.provide(NodeServices.layer)),
  )

  it.live("asks before opening any other address, and stops when denied", () =>
    Effect.gen(function* () {
      const asked: Array<ToolPermissionRequest> = []
      const { tools } = yield* setupTools({
        servers: [server(3000, null)],
        decide: (request) => asked.push(request),
        behavior: "deny",
      })
      const reply = yield* tools("preview_navigate", { url: "http://127.0.0.1:3000/" }, "toolu_1")
      assert.isTrue(reply.isError)
      assert.strictEqual(reply.text, "Nothing was opened. Not that one.")
      assert.strictEqual(asked[0]?.toolName, PREVIEW_NAVIGATE_TOOL)
      assert.strictEqual(asked[0]?.toolUseId, "toolu_1")
    }).pipe(Effect.provide(layer), Effect.provide(NodeServices.layer)),
  )

  it.live("refuses Humanity's own ports and other hosts before asking", () =>
    Effect.gen(function* () {
      const asked: Array<ToolPermissionRequest> = []
      const { tools } = yield* setupTools({ servers: [], decide: (request) => asked.push(request) })
      const own = yield* tools("preview_navigate", { url: "localhost:7420" })
      const remote = yield* tools("preview_navigate", { url: "https://example.com" })
      assert.isTrue(own.isError)
      assert.include(own.text, "Humanity's own")
      assert.isTrue(remote.isError)
      assert.strictEqual(asked.length, 0)
    }).pipe(Effect.provide(layer), Effect.provide(NodeServices.layer)),
  )

  it.live("saves a screenshot in the thread's folder and returns the image", () =>
    Effect.gen(function* () {
      const seen: Array<PreviewAgentRequest> = []
      const { bridge, fs, home, tools } = yield* setupTools({ servers: [] })
      const fiber = yield* Effect.forkChild(answerEach(bridge, seen))
      yield* Effect.sleep("20 millis")
      const reply = yield* tools("preview_screenshot", { selector: " #chart ", full_page: false })
      assert.isFalse(reply.isError)
      assert.deepStrictEqual(reply.image, { data: PNG, mimeType: "image/png" })
      assert.deepStrictEqual(seen[0]?.action, {
        _tag: "Screenshot",
        selector: "#chart",
        fullPage: false,
      })
      const files = yield* fs.readDirectory(join(home, "screenshots", sessionId))
      assert.strictEqual(files.length, 1)
      assert.include(reply.text, `Screenshot saved as ${files[0]}`)
      yield* Fiber.interrupt(fiber)
    }).pipe(Effect.provide(layer), Effect.provide(NodeServices.layer)),
  )

  it.live("asks before using the page, naming what it does, and stops when denied", () =>
    Effect.gen(function* () {
      const asked: Array<ToolPermissionRequest> = []
      const seen: Array<PreviewAgentRequest> = []
      const { bridge, tools } = yield* setupTools({
        servers: [],
        decide: (request) => asked.push(request),
      })
      const fiber = yield* Effect.forkChild(answerEach(bridge, seen))
      yield* Effect.sleep("20 millis")
      const done = yield* tools("preview_act", { action: "click", selector: "#save" }, "toolu_1")
      assert.isFalse(done.isError)
      assert.strictEqual(asked[0]?.toolName, "PreviewAct")
      assert.strictEqual(asked[0]?.toolUseId, "toolu_1")
      assert.deepStrictEqual(asked[0]?.input, {
        action: "click",
        selector: "#save",
        description: "Click #save",
      })
      assert.isTrue((yield* tools("preview_act", { action: "type", selector: "#save" })).isError)
      const denied = yield* setupTools({ servers: [], behavior: "deny" })
      const refused = yield* denied.tools("preview_act", { action: "press", key: "Enter" })
      assert.strictEqual(refused.text, "Nothing was done. Not that one.")
      assert.lengthOf(seen, 1)
      yield* Fiber.interrupt(fiber)
    }).pipe(Effect.provide(layer), Effect.provide(NodeServices.layer)),
  )

  it.live("says in the question how a dialog will be answered", () =>
    Effect.gen(function* () {
      const asked: Array<ToolPermissionRequest> = []
      const seen: Array<PreviewAgentRequest> = []
      const { bridge, tools } = yield* setupTools({
        servers: [],
        decide: (request) => asked.push(request),
      })
      const fiber = yield* Effect.forkChild(answerEach(bridge, seen))
      yield* Effect.sleep("20 millis")
      const click = { action: "click", selector: "#delete" }
      yield* tools("preview_act", click)
      yield* tools("preview_act", { ...click, dialog: "accept" })
      yield* tools("preview_act", { ...click, dialog_text: "Ada" })
      assert.deepStrictEqual(
        asked.map((each) => (each.input as { description: string }).description),
        [
          "Click #delete",
          "Click #delete, and accept any dialog the page opens",
          'Click #delete, and answer any dialog the page opens with "Ada"',
        ],
      )
      assert.deepStrictEqual(
        seen.map(({ action }) => (action._tag === "Act" ? action.dialog : undefined)),
        [
          { accept: false, text: null },
          { accept: true, text: null },
          { accept: true, text: "Ada" },
        ],
      )
      yield* Fiber.interrupt(fiber)
    }).pipe(Effect.provide(layer), Effect.provide(NodeServices.layer)),
  )

  it.live("asks under a name of its own before running JavaScript", () =>
    Effect.gen(function* () {
      const asked: Array<ToolPermissionRequest> = []
      const seen: Array<PreviewAgentRequest> = []
      const { bridge, tools } = yield* setupTools({
        servers: [],
        decide: (request) => asked.push(request),
      })
      const fiber = yield* Effect.forkChild(answerEach(bridge, seen))
      yield* Effect.sleep("20 millis")
      const script = "return await Promise.resolve(document.title)"
      assert.isFalse((yield* tools("preview_evaluate", { script }, "toolu_1")).isError)
      assert.strictEqual(asked[0]?.toolName, "PreviewEvaluate")
      assert.deepStrictEqual(asked[0]?.input, { script })
      assert.deepStrictEqual(seen[0]?.action, {
        _tag: "Evaluate",
        script,
        dialog: { accept: false, text: null },
      })

      const broken = yield* tools("preview_evaluate", { script: "return (" })
      assert.isTrue(broken.isError)
      assert.include(broken.text, "does not parse")
      assert.lengthOf(asked, 1)

      const denied = yield* setupTools({ servers: [], behavior: "deny" })
      const refused = yield* denied.tools("preview_evaluate", { script })
      assert.strictEqual(refused.text, "Nothing was run. Not that one.")
      assert.lengthOf(seen, 1)
      yield* Fiber.interrupt(fiber)
    }).pipe(Effect.provide(layer), Effect.provide(NodeServices.layer)),
  )

  it.live("waits for and resizes the page without asking", () =>
    Effect.gen(function* () {
      const asked: Array<ToolPermissionRequest> = []
      const seen: Array<PreviewAgentRequest> = []
      const { bridge, tools } = yield* setupTools({
        servers: [],
        decide: (request) => asked.push(request),
      })
      const fiber = yield* Effect.forkChild(answerEach(bridge, seen))
      yield* Effect.sleep("20 millis")
      yield* tools("preview_wait_for", { text: "Saved" })
      yield* tools("preview_resize", { device: "iphone-se" })
      yield* tools("preview_resize", { appearance: "dark" })
      assert.deepStrictEqual(
        seen.map((request) => request.action),
        [
          { _tag: "WaitFor", selector: null, text: "Saved", gone: false, timeoutMs: 10_000 },
          {
            _tag: "Resize",
            device: "iphone-se",
            landscape: false,
            width: null,
            height: null,
            appearance: null,
          },
          {
            _tag: "Resize",
            device: null,
            landscape: false,
            width: null,
            height: null,
            appearance: "dark",
          },
        ],
      )
      assert.lengthOf(asked, 0)
      assert.isTrue((yield* tools("preview_wait_for", {})).isError)
      assert.isTrue((yield* tools("preview_resize", { width: 400 })).isError)
      assert.isTrue((yield* tools("preview_resize", { device: "nokia" })).isError)
      yield* Fiber.interrupt(fiber)
    }).pipe(Effect.provide(layer), Effect.provide(NodeServices.layer)),
  )

  it.effect("answers an MCP call with the image before its text", () =>
    Effect.gen(function* () {
      const reply = yield* answerMcp(
        {
          preview: () =>
            Effect.succeed({
              text: "Captured.",
              isError: false,
              image: { data: PNG, mimeType: "image/png" },
            }),
        },
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "preview_screenshot", arguments: {} },
        },
      )
      assert.deepStrictEqual(reply.body, {
        jsonrpc: "2.0",
        id: 1,
        result: {
          content: [
            { type: "image", data: PNG, mimeType: "image/png" },
            { type: "text", text: "Captured." },
          ],
        },
      })
    }),
  )

  it("names the terminal that started a server", () => {
    assert.strictEqual(
      describeServer(server(5173, "t-1"), [terminal("t-1", 2)]),
      'http://localhost:5173/ · port 5173 · node (pid 4242) · started in this thread\'s terminal #2 "dev server"',
    )
    assert.strictEqual(
      describeServer(server(8080, null), []),
      "http://localhost:8080/ · port 8080 · node (pid 4242) · not started in this thread's terminals",
    )
  })
})
