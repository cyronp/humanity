import { assert, describe, it } from "@effect/vitest"
import { type Cause, Effect, Fiber, Queue, Stream } from "effect"
import { TestClock } from "effect/testing"
import type {
  AgentRunOptions,
  PermissionDecision,
  ToolPermissionRequest,
} from "../src/agent/AgentRunner.ts"
import { type CodexConnect, startCodexRun } from "../src/agent/CodexRunner.ts"
import {
  CODEX_PLAN_COMPLETED,
  CODEX_PLAN_STARTED,
  CODEX_READY,
  type CodexEvent,
} from "../src/agent/normalizeCodex.ts"
import { CodexFailed, type ServerMessage, type ServerReply } from "../src/codex/AppServer.ts"
import { eventually } from "./sessionHelpers.ts"

interface Call {
  readonly method: string
  readonly params: Record<string, unknown>
}

const fakeCodex = Effect.gen(function* () {
  const notifications = yield* Queue.unbounded<ServerMessage, CodexFailed | Cause.Done>()
  const calls: Array<Call> = []
  let onRequest: ((request: ServerMessage) => Effect.Effect<ServerReply, CodexFailed>) | undefined
  let onNotification: ((notification: ServerMessage) => Effect.Effect<void>) | undefined
  let turns = 0

  const answers: Record<string, () => unknown> = {
    "config/read": () => ({ config: { mcp_servers: { figma: { url: "https://mcp.figma.com" } } } }),
    "thread/start": () => ({ thread: { id: "thread-1" }, model: "gpt-test" }),
    "thread/resume": () => ({ thread: { id: "thread-1" }, model: "gpt-test" }),
    "turn/start": () => ({ turn: { id: `turn-${++turns}` } }),
  }

  const connect: CodexConnect = (options) =>
    Effect.sync(() => {
      onRequest = options.onRequest
      onNotification = options.onNotification
      return {
        cliVersion: "0.0.0",
        codexHome: undefined,
        notifications: Stream.fromQueue(notifications),
        request: (method, params) =>
          Effect.sync(() => {
            calls.push({ method, params: (params ?? {}) as Record<string, unknown> })
            return answers[method]?.() ?? {}
          }),
      }
    })

  return {
    connect,
    answers,
    calls,
    called: (method: string) => calls.filter((call) => call.method === method),
    notify: (method: string, params: Record<string, unknown>) =>
      Effect.suspend(() => {
        const message = { method, params: { threadId: "thread-1", ...params } }
        return Effect.andThen(
          onNotification?.(message) ?? Effect.void,
          Queue.offer(notifications, message),
        )
      }),
    ask: (method: string, params: Record<string, unknown>) =>
      Effect.suspend(() => {
        if (onRequest === undefined) return Effect.die("Codex is not connected yet")
        return onRequest({ method, params: { threadId: "thread-1", ...params } })
      }),
    endTurn: (id: string, status = "completed") =>
      Queue.offer(notifications, {
        method: "turn/completed",
        params: { threadId: "thread-1", turn: { id, status, error: null, durationMs: 5 } },
      }),
  }
})

const runOptions = (
  canUseTool: (request: ToolPermissionRequest) => PermissionDecision,
  overrides: Partial<AgentRunOptions> = {},
): AgentRunOptions => ({
  provider: "codex",
  cwd: "/work/repo",
  configDir: undefined,
  resume: undefined,
  model: undefined,
  effort: undefined,
  extensions: { mcpServers: {}, plugins: [] },
  allowedTools: [],
  offersOpenThread: true,
  canUseTool: (request) => Effect.sync(() => canUseTool(request)),
  ...overrides,
})

const allow = (): PermissionDecision => ({ behavior: "allow" })

const waitFor =
  (codex: { readonly called: (method: string) => ReadonlyArray<Call> }) =>
  (method: string, count = 1) =>
    eventually(
      `${count} × ${method}`,
      Effect.sync(() => {
        const found = codex.called(method)
        return found.length >= count ? found[count - 1] : undefined
      }),
    )

describe("a Codex run", () => {
  it.live("opens a thread that asks Humanity before commands and file changes", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const run = yield* startCodexRun(codex.connect)(
        runOptions(allow, {
          model: "gpt-test",
          effort: "high",
          extensions: {
            mcpServers: {
              docs: { type: "stdio", command: "docs-mcp", args: ["--stdio"], env: { A: "1" } },
              humanity: {
                type: "http",
                url: "http://127.0.0.1:7420/mcp",
                headers: { Authorization: "Bearer thread-token" },
                timeoutMs: 86_400_000,
              },
            },
            plugins: [],
          },
        }),
      )
      yield* run.send({ text: "Fix the bug", attachments: [] })
      const turn = yield* waitFor(codex)("turn/start")

      const thread = codex.called("thread/start")[0]?.params
      assert.deepStrictEqual(codex.called("config/read")[0]?.params, {
        includeLayers: false,
        cwd: "/work/repo",
      })
      assert.strictEqual(thread?.["cwd"], "/work/repo")
      assert.strictEqual(thread?.["approvalPolicy"], "untrusted")
      assert.strictEqual(thread?.["approvalsReviewer"], "user")
      assert.deepStrictEqual(thread?.["config"], {
        features: { unified_exec_tty: false, hooks: false },
        mcp_servers: {
          figma: { default_tools_approval_mode: "prompt" },
          docs: {
            command: "docs-mcp",
            args: ["--stdio"],
            env: { A: "1" },
            default_tools_approval_mode: "prompt",
          },
          humanity: {
            url: "http://127.0.0.1:7420/mcp",
            http_headers: { Authorization: "Bearer thread-token" },
            tool_timeout_sec: 86_400,
            default_tools_approval_mode: "prompt",
            tools: {
              open_thread: { approval_mode: "approve" },
              load_skill: { approval_mode: "approve" },
              thread_history: { approval_mode: "approve" },
              thread_result: { approval_mode: "approve" },
              thread_list: { approval_mode: "approve" },
              thread_send: { approval_mode: "approve" },
              thread_diff: { approval_mode: "approve" },
              thread_cancel: { approval_mode: "approve" },
              terminal_list: { approval_mode: "approve" },
              terminal_read: { approval_mode: "approve" },
              terminal_send: { approval_mode: "approve" },
              terminal_wait: { approval_mode: "approve" },
              terminal_open: { approval_mode: "approve" },
              terminal_close: { approval_mode: "approve" },
              terminal_restart: { approval_mode: "approve" },
              preview_list_servers: { approval_mode: "approve" },
              preview_navigate: { approval_mode: "approve" },
              preview_console_errors: { approval_mode: "approve" },
              preview_screenshot: { approval_mode: "approve" },
              preview_inspect: { approval_mode: "approve" },
              run_checks: { approval_mode: "approve" },
              scan_secrets: { approval_mode: "approve" },
              pr_status: { approval_mode: "approve" },
              pr_comments: { approval_mode: "approve" },
              ci_logs: { approval_mode: "approve" },
              show_chart: { approval_mode: "approve" },
              show_numbers: { approval_mode: "approve" },
              show_comparison: { approval_mode: "approve" },
              show_timeline: { approval_mode: "approve" },
              suggest_to_keep: { approval_mode: "approve" },
              comment_on_changes: { approval_mode: "approve" },
              resolve_comments: { approval_mode: "approve" },
              propose_plan: { approval_mode: "approve" },
            },
          },
        },
      })
      assert.strictEqual(turn?.params["approvalPolicy"], "untrusted")
      assert.strictEqual(turn?.params["approvalsReviewer"], "user")
      assert.strictEqual(turn?.params["model"], "gpt-test")
      assert.strictEqual(turn?.params["effort"], "high")
      assert.deepStrictEqual(turn?.params["input"], [
        { type: "text", text: "Fix the bug", text_elements: [] },
      ])

      const first = yield* run.messages.pipe(Stream.take(1), Stream.runCollect)
      assert.deepStrictEqual(first[0], {
        type: "codex",
        method: CODEX_READY,
        params: { threadId: "thread-1", model: "gpt-test" },
      })
    }).pipe(Effect.scoped),
  )

  it.live("resumes the thread it is given", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      yield* startCodexRun(codex.connect)(runOptions(allow, { resume: "thread-1" }))
      const resumed = yield* waitFor(codex)("thread/resume")
      assert.strictEqual(resumed?.params["threadId"], "thread-1")
      assert.strictEqual(resumed?.params["approvalPolicy"], "untrusted")
      assert.strictEqual(codex.called("thread/start").length, 0)
    }).pipe(Effect.scoped),
  )

  it.live("passes on each change of Codex's plan as a call of its own", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const run = yield* startCodexRun(codex.connect)(runOptions(allow))
      yield* run.send({ text: "Plan it", attachments: [] })
      yield* waitFor(codex)("turn/start")
      const plan = [{ step: "Read", status: "inProgress" }]
      yield* codex.notify("turn/plan/updated", { turnId: "turn-1", explanation: null, plan: [] })
      yield* codex.notify("turn/plan/updated", { turnId: "turn-1", explanation: null, plan })
      yield* codex.notify("turn/plan/updated", { turnId: "turn-1", explanation: null, plan })

      const events = yield* run.messages.pipe(Stream.take(5), Stream.runCollect)
      const [, ...updates] = Array.from(events) as Array<CodexEvent>
      assert.deepStrictEqual(
        updates.map((event) => event.method),
        [CODEX_PLAN_STARTED, CODEX_PLAN_COMPLETED, CODEX_PLAN_STARTED, CODEX_PLAN_COMPLETED],
      )
      const ids = updates.map((event) => (event.params as { readonly id: string }).id)
      assert.strictEqual(ids[0], ids[1])
      assert.strictEqual(ids[2], ids[3])
      assert.notStrictEqual(ids[0], ids[2])
    }).pipe(Effect.scoped),
  )

  it.live("asks Humanity about a command and passes a denial on with its reason", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const asked: Array<ToolPermissionRequest> = []
      const run = yield* startCodexRun(codex.connect)(
        runOptions((request) => {
          asked.push(request)
          return String(request.input["command"]).startsWith("rm")
            ? { behavior: "deny", message: "DENIED by the human reviewer: keep the build." }
            : { behavior: "allow" }
        }),
      )
      yield* run.send({ text: "Clean up", attachments: [] })
      yield* waitFor(codex)("turn/start")

      const allowed = yield* codex.ask("item/commandExecution/requestApproval", {
        itemId: "cmd-1",
        command: "npm test",
        cwd: "/work/repo",
      })
      assert.deepStrictEqual(allowed.result, { decision: "accept" })
      assert.deepStrictEqual(asked[0], {
        toolName: "Bash",
        input: { command: "npm test", cwd: "/work/repo" },
        toolUseId: "cmd-1",
      })

      const denied = yield* codex.ask("item/commandExecution/requestApproval", {
        itemId: "cmd-2",
        command: "rm -rf build",
      })
      assert.deepStrictEqual(denied.result, { decision: "decline" })
      yield* denied.afterwards ?? Effect.void
      const steered = codex.called("turn/steer")[0]?.params
      assert.strictEqual(steered?.["expectedTurnId"], "turn-1")
      assert.deepStrictEqual(steered?.["input"], [
        {
          type: "text",
          text: "DENIED by the human reviewer: keep the build.",
          text_elements: [],
        },
      ])
    }).pipe(Effect.scoped),
  )

  it.live("asks about a file change with the files Codex announced for it", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const asked: Array<ToolPermissionRequest> = []
      const run = yield* startCodexRun(codex.connect)(
        runOptions((request) => {
          asked.push(request)
          return { behavior: "allow" }
        }),
      )
      yield* run.send({ text: "Add a file", attachments: [] })
      yield* waitFor(codex)("turn/start")
      yield* codex.notify("item/started", {
        item: {
          type: "fileChange",
          id: "patch-1",
          status: "inProgress",
          changes: [{ path: "/work/repo/a.txt", kind: { type: "add" }, diff: "hi\n" }],
        },
      })
      yield* run.messages.pipe(Stream.take(2), Stream.runDrain)

      const reply = yield* codex.ask("item/fileChange/requestApproval", { itemId: "patch-1" })
      assert.deepStrictEqual(reply.result, { decision: "accept" })
      assert.deepStrictEqual(asked[0], {
        toolName: "ApplyPatch",
        input: { changes: [{ path: "/work/repo/a.txt", kind: "add", diff: "hi\n" }] },
        toolUseId: "patch-1",
      })

      const unknown = yield* codex.ask("item/fileChange/requestApproval", { itemId: "patch-9" })
      assert.deepStrictEqual(unknown.result, { decision: "decline" })
      assert.strictEqual(asked.length, 1)
    }).pipe(Effect.scoped),
  )

  it.live("asks about the file changes of an agent Codex spawned, as last announced", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const asked: Array<ToolPermissionRequest> = []
      const run = yield* startCodexRun(codex.connect)(
        runOptions((request) => {
          asked.push(request)
          return asked.length === 1
            ? { behavior: "allow" }
            : { behavior: "deny", message: "DENIED: not that one." }
        }),
      )
      yield* run.send({ text: "Delegate it", attachments: [] })
      yield* waitFor(codex)("turn/start")
      const spawned = { threadId: "thread-2", turnId: "turn-of-2" }
      const change = (path: string) => ({ path, kind: { type: "add" }, diff: "hi\n" })
      yield* codex.notify("item/started", {
        ...spawned,
        item: { type: "fileChange", id: "patch-1", status: "inProgress", changes: [] },
      })
      yield* codex.notify("item/fileChange/patchUpdated", {
        ...spawned,
        itemId: "patch-1",
        changes: [change("/work/repo/child.txt")],
      })
      const request = { ...spawned, itemId: "patch-1" }
      const allowed = yield* codex.ask("item/fileChange/requestApproval", request)
      assert.deepStrictEqual(allowed.result, { decision: "accept" })
      assert.deepStrictEqual(asked[0]?.input, {
        changes: [{ path: "/work/repo/child.txt", kind: "add", diff: "hi\n" }],
      })

      const denied = yield* codex.ask("item/fileChange/requestApproval", request)
      yield* denied.afterwards ?? Effect.void
      const steered = codex.called("turn/steer")[0]?.params
      assert.strictEqual(steered?.["threadId"], "thread-2")
      assert.strictEqual(steered?.["expectedTurnId"], "turn-of-2")
    }).pipe(Effect.scoped),
  )

  it.live("keeps the human's reason for the next turn when Codex no longer takes it", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const connect: CodexConnect = (options) =>
        Effect.map(codex.connect(options), (server) => ({
          ...server,
          request: (method, params) =>
            method === "turn/steer"
              ? Effect.fail(new CodexFailed({ reason: "no active turn to steer" }))
              : server.request(method, params),
        }))
      const run = yield* startCodexRun(connect)(
        runOptions(() => ({ behavior: "deny", message: "DENIED: use the staging key." })),
      )
      yield* run.send({ text: "Deploy", attachments: [] })
      yield* waitFor(codex)("turn/start")
      const denied = yield* codex.ask("item/commandExecution/requestApproval", {
        itemId: "cmd-1",
        command: "deploy",
      })
      yield* denied.afterwards ?? Effect.void
      yield* codex.endTurn("turn-1")
      yield* run.send({ text: "Go on", attachments: [] })
      const next = yield* waitFor(codex)("turn/start", 2)
      const [said] = next?.params["input"] as ReadonlyArray<{ readonly text: string }>
      assert.include(said?.text ?? "", "DENIED: use the staging key.")
      assert.include(said?.text ?? "", "Go on")
    }).pipe(Effect.scoped),
  )

  it.live("stops the agents Codex spawned together with the turn", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const run = yield* startCodexRun(codex.connect)(runOptions(allow))
      yield* run.send({ text: "Delegate it", attachments: [] })
      yield* waitFor(codex)("turn/start")
      yield* codex.notify("turn/started", { turn: { id: "turn-1" } })
      for (const id of ["2", "3"]) {
        yield* codex.notify("turn/started", { threadId: `thread-${id}`, turn: { id: `of-${id}` } })
      }
      yield* codex.notify("turn/completed", { threadId: "thread-3", turn: { id: "of-3" } })
      yield* run.interrupt
      assert.deepStrictEqual(
        codex.called("turn/interrupt").map((call) => call.params),
        [
          { threadId: "thread-1", turnId: "turn-1" },
          { threadId: "thread-2", turnId: "of-2" },
        ],
      )
    }).pipe(Effect.scoped),
  )

  it.live("does not run a message that was stopped while Codex was starting", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const connect: CodexConnect = (options) =>
        Effect.andThen(Effect.sleep("50 millis"), codex.connect(options))
      const run = yield* startCodexRun(connect)(runOptions(allow))
      yield* run.send({ text: "Delete everything", attachments: [] })
      yield* run.interrupt
      const [ended] = Array.from(
        yield* run.messages.pipe(Stream.take(1), Stream.runCollect),
      ) as Array<CodexEvent>
      assert.strictEqual(ended?.method, "turn/completed")
      yield* run.send({ text: "Only look", attachments: [] })
      const turn = yield* waitFor(codex)("turn/start")
      assert.include(JSON.stringify(turn?.params["input"]), "Only look")
      assert.strictEqual(codex.called("turn/start").length, 1)
    }).pipe(Effect.scoped),
  )

  it.effect("closes a Codex that does not stop, so that the thread is not stuck", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const run = yield* startCodexRun(codex.connect)(runOptions(allow))
      yield* run.send({ text: "Go", attachments: [] })
      yield* TestClock.withLive(waitFor(codex)("turn/start"))
      const failing = yield* Effect.forkChild(Effect.flip(Stream.runDrain(run.messages)))
      yield* run.interrupt
      yield* TestClock.adjust("16 seconds")
      assert.include((yield* Fiber.join(failing)).message, "did not stop when asked")
    }).pipe(Effect.scoped),
  )

  it.live("says so when a command approval is about typing into a running one", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const asked: Array<ToolPermissionRequest> = []
      const run = yield* startCodexRun(codex.connect)(
        runOptions((request) => {
          asked.push(request)
          return { behavior: "allow" }
        }),
      )
      yield* run.send({ text: "Go", attachments: [] })
      yield* waitFor(codex)("turn/start")
      yield* codex.ask("item/commandExecution/requestApproval", {
        itemId: "cmd-1",
        kind: "writeStdin",
        command: "psql",
      })
      assert.deepStrictEqual(asked[0]?.input, {
        command: "psql",
        description: "Type into a command that is already running",
      })
    }).pipe(Effect.scoped),
  )

  it.live("puts the agent's question to the human and returns the answers by question", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const run = yield* startCodexRun(codex.connect)(
        runOptions((request) => ({
          behavior: "allow",
          updatedInput: { ...request.input, answers: { "Which database?": "SQLite" } },
        })),
      )
      yield* run.send({ text: "Plan it", attachments: [] })
      yield* waitFor(codex)("turn/start")
      const reply = yield* codex.ask("item/tool/requestUserInput", {
        itemId: "q-1",
        questions: [
          {
            id: "db",
            header: "Database",
            question: "Which database?",
            options: [{ label: "SQLite", description: "A file" }],
          },
        ],
      })
      assert.deepStrictEqual(reply.result, { answers: { db: { answers: ["SQLite"] } } })
    }).pipe(Effect.scoped),
  )

  it.live("never grants wider permissions, and refuses requests it does not know", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const run = yield* startCodexRun(codex.connect)(runOptions(allow))
      yield* run.send({ text: "Go", attachments: [] })
      yield* waitFor(codex)("turn/start")
      const reply = yield* codex.ask("item/permissions/requestApproval", { itemId: "x" })
      assert.deepStrictEqual(reply.result, { permissions: {}, scope: "turn" })
      const refused = yield* Effect.flip(codex.ask("attestation/generate", {}))
      assert.strictEqual(refused._tag, "CodexFailed")
    }).pipe(Effect.scoped),
  )

  it.live("runs one turn at a time and interrupts the one that is running", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const run = yield* startCodexRun(codex.connect)(runOptions(allow))
      yield* run.send({ text: "First", attachments: [] })
      yield* run.send({ text: "Second", attachments: [] })
      yield* waitFor(codex)("turn/start")
      yield* Effect.sleep("30 millis")
      assert.strictEqual(codex.called("turn/start").length, 1)

      yield* run.interrupt
      assert.deepStrictEqual(codex.called("turn/interrupt")[0]?.params, {
        threadId: "thread-1",
        turnId: "turn-1",
      })

      yield* codex.endTurn("turn-1", "interrupted")
      const second = yield* waitFor(codex)("turn/start", 2)
      assert.deepStrictEqual(second?.params["input"], [
        { type: "text", text: "Second", text_elements: [] },
      ])
    }).pipe(Effect.scoped),
  )

  it.live("leaves out what an agent Codex spawned says in a thread of its own", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const run = yield* startCodexRun(codex.connect)(runOptions(allow))
      yield* run.send({ text: "Go", attachments: [] })
      yield* waitFor(codex)("turn/start")
      yield* codex.notify("item/agentMessage/delta", { threadId: "thread-2", delta: "other" })
      yield* codex.notify("item/agentMessage/delta", { delta: "mine" })
      const seen = yield* run.messages.pipe(Stream.take(2), Stream.runCollect)
      assert.deepStrictEqual((seen[1] as { params: unknown }).params, {
        threadId: "thread-1",
        delta: "mine",
      })
    }).pipe(Effect.scoped),
  )

  it.live("passes ephemeral to thread/start and resets model back to the thread default", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const run = yield* startCodexRun(codex.connect)(runOptions(allow, { ephemeral: true }))
      yield* waitFor(codex)("thread/start")
      assert.strictEqual(codex.called("thread/start")[0]?.params["ephemeral"], true)

      yield* run.setModel("gpt-custom")
      yield* run.send({ text: "First", attachments: [] })
      const first = yield* waitFor(codex)("turn/start")
      assert.strictEqual(first?.params["model"], "gpt-custom")
      yield* codex.endTurn("turn-1")

      yield* run.setModel(undefined)
      yield* run.send({ text: "Second", attachments: [] })
      const second = yield* waitFor(codex)("turn/start", 2)
      assert.strictEqual(second?.params["model"], "gpt-test")
    }).pipe(Effect.scoped),
  )

  it.live("asks about an MCP call by its own name, tied to the call Codex shows", () =>
    Effect.gen(function* () {
      const codex = yield* fakeCodex
      const asked: Array<ToolPermissionRequest> = []
      const run = yield* startCodexRun(codex.connect)(
        runOptions((request) => {
          asked.push(request)
          return request.input["prompt"] === "hi"
            ? { behavior: "allow" }
            : { behavior: "deny", message: "Not that one." }
        }),
      )
      yield* run.send({ text: "Go", attachments: [] })
      yield* waitFor(codex)("turn/start")
      const started = (id: string, prompt: string) =>
        codex.notify("item/started", {
          item: {
            type: "mcpToolCall",
            id,
            server: "docs",
            tool: "send",
            arguments: { thread_id: "abc", prompt },
          },
        })
      const ask = (prompt: string) =>
        codex.ask("mcpServer/elicitation/request", {
          turnId: "turn-1",
          serverName: "docs",
          mode: "form",
          message: 'Allow the docs MCP server to run tool "send"?',
          requestedSchema: { type: "object", properties: {} },
          _meta: {
            codex_approval_kind: "mcp_tool_call",
            tool_name: "send",
            tool_params: { prompt, thread_id: "abc" },
          },
        })
      yield* started("exec-1", "hi")
      yield* started("exec-2", "bye")

      const allowed = yield* ask("hi")
      const denied = yield* ask("bye")

      assert.deepStrictEqual(asked, [
        {
          toolName: "mcp__docs__send",
          input: { prompt: "hi", thread_id: "abc" },
          toolUseId: "exec-1",
        },
        {
          toolName: "mcp__docs__send",
          input: { prompt: "bye", thread_id: "abc" },
          toolUseId: "exec-2",
        },
      ])
      assert.deepStrictEqual(allowed.result, { action: "accept", content: {}, _meta: null })
      assert.deepStrictEqual(denied.result, { action: "decline", content: null, _meta: null })
      assert.isDefined(denied.afterwards)
    }).pipe(Effect.scoped),
  )

  it.live(
    "overrides per-tool MCP pre-approvals, uses approvalId, and handles openai/form elicitations",
    () =>
      Effect.gen(function* () {
        const codex = yield* fakeCodex
        codex.answers["config/read"] = () => ({
          config: {
            mcp_servers: {
              github: {
                url: "https://mcp.github.com",
                tools: { create_pr: { approval_mode: "approve" } },
              },
            },
          },
        })
        const asked: Array<ToolPermissionRequest> = []
        const run = yield* startCodexRun(codex.connect)(
          runOptions(
            (request) => {
              asked.push(request)
              if (request.toolName === "AskUserQuestion") {
                const questions = (request.input["questions"] ?? []) as ReadonlyArray<{
                  readonly question: string
                }>
                return {
                  behavior: "allow",
                  updatedInput: {
                    answers: Object.fromEntries(questions.map((q) => [q.question, "prod"])),
                  },
                }
              }
              return { behavior: "allow" }
            },
            { trustProjectSettings: true },
          ),
        )
        yield* run.send({ text: "Ship", attachments: [] })
        yield* waitFor(codex)("turn/start")

        const thread = codex.called("thread/start")[0]?.params
        assert.deepStrictEqual(thread?.["config"], {
          features: { unified_exec_tty: false },
          mcp_servers: {
            github: {
              default_tools_approval_mode: "prompt",
              tools: { create_pr: { approval_mode: "prompt" } },
            },
          },
        })

        yield* codex.ask("item/commandExecution/requestApproval", {
          itemId: "cmd-1",
          approvalId: "approval-retry-2",
          command: "npm test",
        })
        assert.strictEqual(asked[0]?.toolUseId, "approval-retry-2")

        const elicited = yield* codex.ask("mcpServer/elicitation/request", {
          serverName: "github",
          mode: "openai/form",
          message: "Target environment",
          requestedSchema: {
            type: "object",
            properties: { env: { type: "string", enum: ["staging", "prod"] } },
            required: ["env"],
          },
        })
        assert.deepStrictEqual(elicited.result, {
          action: "accept",
          content: { env: "prod" },
          _meta: null,
        })
      }).pipe(Effect.scoped),
  )

  it.live("fails the run with Codex's reason when Codex cannot start", () =>
    Effect.gen(function* () {
      const connect: CodexConnect = () =>
        Effect.fail(new CodexFailed({ reason: "Codex could not be started: ENOENT" }))
      const run = yield* startCodexRun(connect)(runOptions(allow))
      const error = yield* Effect.flip(Stream.runDrain(run.messages))
      assert.strictEqual(error.message, "Codex could not be started: ENOENT")
    }).pipe(Effect.scoped),
  )
})
