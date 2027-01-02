import { assert, describe, it } from "@effect/vitest"
import {
  APP_TOOL_NAMES,
  HUMANITY_BASE_TOKENS,
  HUMANITY_TOOL_TOKENS,
  ProjectId,
  SessionId,
} from "@humanity/contracts"
import { Effect, Exit, Layer, Scope } from "effect"
import {
  callerToolUseId,
  answerMcp,
  HumanityMcp,
  SPLIT_WORK_TOOL_DEFINITION,
  type HumanityTools,
  OpenThreadFailed,
  type OpenThreadRequest,
  ORCHESTRATOR_CAPABILITIES_TOOL_DEFINITION,
  TOOL_CALL_TOOL_DEFINITION,
  TOOL_SEARCH_TOOL_DEFINITION,
} from "../src/mcp/HumanityMcp.ts"
import { ServerConfig } from "../src/ServerConfig.ts"
import { PLAN_TOOL_DEFINITION } from "../src/agent/planTool.ts"
import { THREAD_RESULT_TOOL_DEFINITION } from "../src/agent/threadResult.ts"
import { THREAD_CONTROL_TOOL_DEFINITIONS } from "../src/agent/threadTools.ts"
import { systemPromptAppend } from "../src/agent/AgentRunnerLive.ts"
import { SETUP_TOOL_DEFINITIONS } from "../src/agent/setupTools.ts"
import { CHECK_TOOL_DEFINITIONS } from "../src/checks/agentTools.ts"
import { FORGE_TOOL_DEFINITIONS } from "../src/forge/agentTools.ts"
import { PREVIEW_TOOL_DEFINITIONS } from "../src/preview/agentTools.ts"
import { REVIEW_TOOL_DEFINITIONS } from "../src/agent/reviewTools.ts"
import { VISUAL_TOOL_DEFINITIONS } from "../src/agent/visualTools.ts"
import { HUMANITY_INSTRUCTIONS, TERMINAL_TOOL_DEFINITIONS } from "../src/terminal/agentTools.ts"

const recordingTools = () => {
  const asked: Array<OpenThreadRequest> = []
  const terminalCalls: Array<{ readonly tool: string; readonly args: unknown }> = []
  const tools: HumanityTools = {
    terminal: (tool, args) =>
      Effect.sync(() => {
        terminalCalls.push({ tool, args })
        return { text: `${tool} done`, isError: tool === "terminal_close" }
      }),
    openThread: (request) =>
      request.prompt === "fail"
        ? Effect.fail(new OpenThreadFailed({ reason: "No thread was opened: it failed." }))
        : Effect.sync(() => {
            asked.push(request)
            return {
              sessionId: SessionId.make("s2"),
              projectId: ProjectId.make("p1"),
              title: request.title ?? "Untitled",
              provider: request.provider ?? "claude-code",
              model: request.model ?? null,
              effort: request.effort ?? null,
            }
          }),
  }
  return { tools, asked, terminalCalls }
}

const call = (id: number, method: string, params?: unknown) => ({
  jsonrpc: "2.0",
  id,
  method,
  ...(params === undefined ? {} : { params }),
})

const openThread = (args: unknown) =>
  call(3, "tools/call", { name: "open_thread", arguments: args })

describe("Humanity's MCP server", () => {
  it.effect("introduces itself in the client's protocol version, or its own newest", () =>
    Effect.gen(function* () {
      const { tools } = recordingTools()
      const known = yield* answerMcp(
        tools,
        call(0, "initialize", { protocolVersion: "2025-06-18", capabilities: {} }),
      )
      assert.strictEqual(known.status, 200)
      assert.deepInclude(known.body as object, {
        jsonrpc: "2.0",
        id: 0,
        result: {
          protocolVersion: "2025-06-18",
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "humanity", title: "Humanity", version: "0.1.0" },
          instructions: HUMANITY_INSTRUCTIONS,
        },
      })
      const newer = yield* answerMcp(
        tools,
        call(1, "initialize", { protocolVersion: "2099-01-01" }),
      )
      assert.strictEqual(
        (newer.body as { result: { protocolVersion: string } }).result.protocolVersion,
        "2025-11-25",
      )
    }),
  )

  it.effect("accepts notifications with nothing to say, and refuses what it does not know", () =>
    Effect.gen(function* () {
      const { tools } = recordingTools()
      assert.deepStrictEqual(
        yield* answerMcp(tools, { jsonrpc: "2.0", method: "notifications/initialized" }),
        { status: 202 },
      )
      const unknown = yield* answerMcp(tools, call(4, "server/discover"))
      assert.deepStrictEqual(unknown.body, {
        jsonrpc: "2.0",
        id: 4,
        error: { code: -32601, message: "Method not found: server/discover" },
      })
      const noTool = yield* answerMcp(tools, call(5, "tools/call", { name: "rm_rf" }))
      assert.strictEqual((noTool.body as { error: { code: number } }).error.code, -32602)
      const notRpc = yield* answerMcp(tools, { hello: "there" })
      assert.strictEqual((notRpc.body as { error: { code: number } }).error.code, -32600)
      assert.deepStrictEqual((yield* answerMcp(tools, call(6, "ping"))).body, {
        jsonrpc: "2.0",
        id: 6,
        result: {},
      })
    }),
  )

  it.effect("says whether an agent may open threads on its own", () =>
    Effect.gen(function* () {
      const { tools } = recordingTools()
      const listed = (splitsWork: boolean) =>
        Effect.map(answerMcp({ ...tools, splitsWork }, call(2, "tools/list")), ({ body }) =>
          JSON.stringify(
            (body as { result: { tools: ReadonlyArray<{ name: string }> } }).result.tools.find(
              ({ name }) => name === "open_thread",
            ),
          ),
        )
      assert.include(yield* listed(false), "never on your own initiative")
      assert.notInclude(yield* listed(false), "human_asked")
      assert.include(yield* listed(true), "at most 4 at once")
      assert.include(yield* listed(true), '"required":["prompt","human_asked"]')
    }),
  )

  it.effect("lists open_thread with every provider and effort it takes", () =>
    Effect.gen(function* () {
      const { tools } = recordingTools()
      const listed = yield* answerMcp(tools, call(2, "tools/list"))
      const [tool] = (
        listed.body as {
          result: {
            tools: ReadonlyArray<{
              name: string
              _meta: Record<string, unknown>
              inputSchema: {
                properties: Record<string, { enum?: ReadonlyArray<string> }>
                required: ReadonlyArray<string>
              }
            }>
          }
        }
      ).result.tools
      assert.strictEqual(tool?.name, "open_thread")
      assert.isTrue(tool?._meta["anthropic/alwaysLoad"])
      assert.isTrue(tool?._meta["antigravity/alwaysLoad"])
      assert.deepStrictEqual(tool?.inputSchema.required, ["prompt"])
      assert.deepStrictEqual(tool?.inputSchema.properties["provider"]?.enum, [
        "claude-code",
        "codex",
        "kiro",
        "antigravity",
        "acp",
      ])
      assert.deepStrictEqual(tool?.inputSchema.properties["effort"]?.enum, [
        "low",
        "medium",
        "high",
        "xhigh",
        "max",
      ])
    }),
  )

  it.effect("lists, describes and answers only the tools it was given", () =>
    Effect.gen(function* () {
      const { tools } = recordingTools()
      const names = (reply: { readonly body?: unknown }) =>
        (reply.body as { result: { tools: ReadonlyArray<{ name: string }> } }).result.tools.map(
          (tool) => tool.name,
        )
      const instructions = (reply: { readonly body?: unknown }) =>
        (reply.body as { result: { instructions?: string } }).result.instructions

      const terminalsOnly: HumanityTools = { terminal: tools.terminal! }
      const listed = names(yield* answerMcp(terminalsOnly, call(1, "tools/list")))
      assert.notInclude(listed, "open_thread")
      assert.include(listed, "terminal_list")
      assert.strictEqual(
        instructions(yield* answerMcp(terminalsOnly, call(2, "initialize"))),
        HUMANITY_INSTRUCTIONS,
      )
      const refused = yield* answerMcp(terminalsOnly, openThread({ prompt: "hi" }))
      assert.strictEqual((refused.body as { error: { code: number } }).error.code, -32602)

      const openThreadOnly: HumanityTools = { openThread: tools.openThread! }
      assert.deepStrictEqual(names(yield* answerMcp(openThreadOnly, call(4, "tools/list"))), [
        "open_thread",
      ])
      assert.isUndefined(instructions(yield* answerMcp(openThreadOnly, call(5, "initialize"))))
      const noTerminal = yield* answerMcp(
        openThreadOnly,
        call(6, "tools/call", { name: "terminal_list", arguments: {} }),
      )
      assert.strictEqual((noTerminal.body as { error: { code: number } }).error.code, -32602)
    }),
  )

  it.effect("defers secondary tools behind tool_search and tool_call when enabled", () =>
    Effect.gen(function* () {
      const { tools } = recordingTools()
      let calledVisual: string | undefined
      const deferred: HumanityTools = {
        ...tools,
        deferSecondaryTools: true,
        capabilities: () =>
          Effect.succeed({ text: "Providers:\n- claude-code: signed in", isError: false }),
        visuals: (name) =>
          Effect.sync(() => {
            calledVisual = name
            return { text: "chart shown", isError: false }
          }),
      }
      const listed = yield* answerMcp(deferred, call(10, "tools/list"))
      const names = (
        listed.body as { result: { tools: ReadonlyArray<{ name: string }> } }
      ).result.tools.map((tool) => tool.name)
      assert.include(names, "orchestrator_capabilities")
      assert.include(names, "tool_search")
      assert.include(names, "tool_call")
      assert.notInclude(names, "show_chart")

      const caps = yield* answerMcp(
        deferred,
        call(11, "tools/call", { name: "orchestrator_capabilities", arguments: {} }),
      )
      assert.include(
        (caps.body as { result: { content: [{ text: string }] } }).result.content[0].text,
        "claude-code: signed in",
      )

      const found = yield* answerMcp(
        deferred,
        call(12, "tools/call", { name: "tool_search", arguments: { query: "chart" } }),
      )
      assert.include(
        (found.body as { result: { content: [{ text: string }] } }).result.content[0].text,
        "show_chart",
      )

      const invoked = yield* answerMcp(
        deferred,
        call(13, "tools/call", {
          name: "tool_call",
          arguments: { name: "show_chart", arguments: { title: "Demo" } },
        }),
      )
      assert.strictEqual(calledVisual, "show_chart")
      assert.strictEqual(
        (invoked.body as { result: { content: [{ text: string }] } }).result.content[0].text,
        "chart shown",
      )
    }),
  )

  it.effect("finds the tools a search means first, in a reply agents take whole", () =>
    Effect.gen(function* () {
      const nothing = () => Effect.succeed({ text: "", isError: false })
      const deferred: HumanityTools = {
        deferSecondaryTools: true,
        app: { offered: APP_TOOL_NAMES, call: nothing },
        setup: nothing,
        preview: nothing,
        forge: nothing,
        visuals: nothing,
        review: nothing,
      }
      const search = (query: string) =>
        Effect.map(
          answerMcp(deferred, call(1, "tools/call", { name: "tool_search", arguments: { query } })),
          (reply) => {
            const { text } = (reply.body as { result: { content: [{ text: string }] } }).result
              .content[0]
            assert.isBelow(Buffer.byteLength(text), 10_000, query)
            return (JSON.parse(text) as { tools: ReadonlyArray<{ name: string }> }).tools.map(
              (tool) => tool.name,
            )
          },
        )
      for (const name of yield* search("pr")) assert.match(name, /^pr_/)
      for (const [query, first] of [
        ["create pull request", "pr_create"],
        ["merge the PR", "pr_merge"],
        ["schedule", "schedule_task"],
        ["secret", "request_secret"],
        ["chart", "show_chart"],
        ["take a screenshot", "preview_screenshot"],
        ["CI logs", "ci_logs"],
      ] as const) {
        assert.strictEqual((yield* search(query))[0], first, query)
      }
      assert.deepStrictEqual(yield* search("pr_create, pr_read"), ["pr_create", "pr_read"])
      assert.include(yield* search(""), "thread_search")
    }),
  )

  it.effect("reads arguments sent as text, and names a tool it does not have", () =>
    Effect.gen(function* () {
      const given: Array<unknown> = []
      const deferred: HumanityTools = {
        deferSecondaryTools: true,
        visuals: (_, args) =>
          Effect.sync(() => {
            given.push(args)
            return { text: "shown", isError: false }
          }),
      }
      const invoke = (args: unknown) =>
        answerMcp(deferred, call(1, "tools/call", { name: "tool_call", arguments: args }))
      yield* invoke({ name: "show_chart", arguments: '{"title":"Demo"}' })
      yield* invoke({ name: "show_chart" })
      assert.deepStrictEqual(given, [{ title: "Demo" }, {}])
      const missing = (yield* invoke({ name: "show_film" })).body as {
        result: { content: [{ text: string }]; isError: boolean }
      }
      assert.isTrue(missing.result.isError)
      assert.include(missing.result.content[0].text, "show_film")
    }),
  )

  it("costs about as many tokens as Settings says", () => {
    const sent = (tool: {
      readonly name: string
      readonly description: string
      readonly inputSchema: unknown
    }) =>
      JSON.stringify({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })
    const estimate = (text: string) => text.length / 3.6
    const terminals = TERMINAL_TOOL_DEFINITIONS.map(sent).join("") + HUMANITY_INSTRUCTIONS
    const openThread =
      sent(SPLIT_WORK_TOOL_DEFINITION) +
      sent(ORCHESTRATOR_CAPABILITIES_TOOL_DEFINITION) +
      sent(THREAD_RESULT_TOOL_DEFINITION) +
      THREAD_CONTROL_TOOL_DEFINITIONS.map(sent).join("") +
      systemPromptAppend(true).slice(systemPromptAppend(false).length)
    for (const [tool, text] of [
      ["terminals", terminals],
      ["openThread", openThread],
      ["visuals", VISUAL_TOOL_DEFINITIONS.map(sent).join("")],
      ["review", REVIEW_TOOL_DEFINITIONS.map(sent).join("")],
      ["setup", SETUP_TOOL_DEFINITIONS.map(sent).join("")],
      ["preview", PREVIEW_TOOL_DEFINITIONS.map(sent).join("")],
      ["checks", CHECK_TOOL_DEFINITIONS.map(sent).join("")],
      ["forge", FORGE_TOOL_DEFINITIONS.map(sent).join("")],
      [
        "base",
        [PLAN_TOOL_DEFINITION, TOOL_SEARCH_TOOL_DEFINITION, TOOL_CALL_TOOL_DEFINITION]
          .map(sent)
          .join(""),
      ],
    ] as const) {
      const shown = tool === "base" ? HUMANITY_BASE_TOKENS : HUMANITY_TOOL_TOKENS[tool]
      const ratio = estimate(text) / shown
      assert.isTrue(
        ratio > 0.8 && ratio < 1.2,
        `${tool}: about ${Math.round(estimate(text))} tokens now, Settings says ${shown}`,
      )
    }
  })

  it.effect("opens a thread on the provider, model and effort asked for", () =>
    Effect.gen(function* () {
      const { tools, asked } = recordingTools()
      const opened = yield* answerMcp(
        tools,
        openThread({
          prompt: "Fix the flaky test",
          title: "Flaky",
          provider: "kiro",
          model: "claude-sonnet-5.5",
          effort: "high",
        }),
      )
      assert.deepStrictEqual(asked, [
        {
          prompt: "Fix the flaky test",
          title: "Flaky",
          provider: "kiro",
          model: "claude-sonnet-5.5",
          effort: "high",
        },
      ])
      const result = (opened.body as { result: { content: [{ text: string }]; isError?: true } })
        .result
      assert.isUndefined(result.isError)
      assert.include(result.content[0].text, 'Opened the thread "Flaky" on Kiro, claude-sonnet-5.5')
      assert.include(result.content[0].text, "[Flaky](/projects/p1/sessions/s2)")

      yield* answerMcp(tools, openThread({ prompt: "Again", provider: null, effort: null }))
      assert.deepStrictEqual(asked[1], { prompt: "Again", provider: null, effort: null })
    }),
  )

  it.effect("tells the agent why no thread was opened, as a tool error it can act on", () =>
    Effect.gen(function* () {
      const { tools, asked } = recordingTools()
      const errorText = (reply: { readonly body?: unknown }) => {
        const result = (reply.body as { result: { content: [{ text: string }]; isError?: true } })
          .result
        assert.isTrue(result.isError)
        return result.content[0].text
      }
      assert.match(
        errorText(yield* answerMcp(tools, openThread({ prompt: "x", provider: "gemini" }))),
        /provider` \(claude-code, codex, kiro, antigravity, acp\)/,
      )
      assert.match(errorText(yield* answerMcp(tools, openThread({}))), /Pass `prompt`/)
      assert.strictEqual(
        errorText(yield* answerMcp(tools, openThread({ prompt: "fail" }))),
        "No thread was opened: it failed.",
      )
      assert.lengthOf(asked, 0)
    }),
  )

  it.effect("answers a batch message by message, leaving out its notifications", () =>
    Effect.gen(function* () {
      const { tools } = recordingTools()
      const reply = yield* answerMcp(tools, [
        { jsonrpc: "2.0", method: "notifications/initialized" },
        call(7, "ping"),
      ])
      assert.deepStrictEqual(reply, {
        status: 200,
        body: [{ jsonrpc: "2.0", id: 7, result: {} }],
      })
      assert.strictEqual((yield* answerMcp(tools, [])).status, 400)
    }),
  )

  it.effect("gives each thread its own token, good only while its agent runs", () =>
    Effect.gen(function* () {
      const mcp = yield* HumanityMcp
      const first = recordingTools()
      const scope = yield* Scope.make()
      const server = yield* mcp.serve(first.tools).pipe(Scope.provide(scope))
      const other = yield* mcp.serve(recordingTools().tools).pipe(Scope.provide(scope))
      if (server.type !== "http" || other.type !== "http") return assert.fail("expected HTTP")

      assert.strictEqual(server.url, "http://127.0.0.1:7999/mcp")
      const authorization = server.headers["Authorization"]
      assert.notStrictEqual(authorization, other.headers["Authorization"])
      assert.strictEqual(mcp.toolsFor(authorization), first.tools)
      assert.isUndefined(mcp.toolsFor(undefined))
      assert.isUndefined(mcp.toolsFor(authorization?.replace("Bearer ", "")))
      assert.isUndefined(mcp.toolsFor("Bearer not-a-thread"))

      yield* Scope.close(scope, Exit.void)
      assert.isUndefined(mcp.toolsFor(authorization))
    }).pipe(
      Effect.provide(
        HumanityMcp.layer.pipe(
          Layer.provide(
            Layer.succeed(ServerConfig, {
              host: "127.0.0.1",
              port: 7999,
            } as ServerConfig["Service"]),
          ),
        ),
      ),
    ),
  )
})

describe("callerToolUseId", () => {
  it("reads the tool use id a provider puts in the call's _meta", () => {
    assert.strictEqual(
      callerToolUseId({ name: "terminal_send", _meta: { "claudecode/toolUseId": "toolu_1" } }),
      "toolu_1",
    )
    assert.strictEqual(callerToolUseId({ _meta: { callId: "exec-1" } }), "exec-1")
    assert.isUndefined(callerToolUseId({ name: "terminal_send" }))
    assert.isUndefined(callerToolUseId({ _meta: { "claudecode/toolUseId": " " } }))
  })
})
