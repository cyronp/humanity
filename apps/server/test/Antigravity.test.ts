import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { ToolCallFields } from "../src/acp/protocol.ts"
import {
  antigravityEdit,
  antigravityMcpTool,
  antigravityModelsFromList,
  antigravityPlanUsage,
  antigravityProfile,
  antigravitySettingsProblem,
  antigravitySignedIn,
  applyReplacements,
} from "../src/antigravity/Antigravity.ts"

const call = (fields: Partial<ToolCallFields>): ToolCallFields => ({
  toolCallId: "call_1",
  ...fields,
})

const files =
  (contents: Readonly<Record<string, string>>) =>
  (path: string): Effect.Effect<string | undefined> =>
    Effect.succeed(contents[path.replaceAll("\\", "/").replace(/^[A-Za-z]:/, "")])

describe("antigravityModelsFromList", () => {
  it("offers a model once for all the thinking levels it lists", () => {
    const listed = [
      "gemini-4-neon-low       Gemini 4 Neon (Low)",
      "gemini-4-neon-high      Gemini 4 Neon (High)",
      "gemini-4-neon-xhigh     Gemini 4 Neon (XHigh)",
      "gemini-3.8-flash-medium  Gemini 3.8 Flash (Medium)",
      "gemini-pro-orchestrator-neon   Orchestrator (Neon)",
      "",
    ].join("\n")
    assert.deepStrictEqual(antigravityModelsFromList(listed), [
      {
        value: "gemini-4-neon",
        displayName: "Gemini 4 Neon",
        description: "Thinking: low, high, xhigh",
        efforts: ["low", "high", "xhigh"],
      },
      {
        value: "gemini-3.8-flash-medium",
        displayName: "Gemini 3.8 Flash (Medium)",
        description: "",
      },
      {
        value: "gemini-pro-orchestrator-neon",
        displayName: "Orchestrator (Neon)",
        description: "",
      },
    ])
  })

  it("lists nothing when the CLI prints only names", () => {
    assert.deepStrictEqual(antigravityModelsFromList("Claude Opus 5.5 (Low)\nGPT-OSS 120B\n"), [])
  })
})

describe("antigravitySignedIn", () => {
  it("reads a listing as signed in and an authentication error as signed out", () => {
    assert.isTrue(
      antigravitySignedIn({
        exitCode: 0,
        stdout: "gemini-4-neon-low  Gemini 4 Neon (Low)",
        stderr: "",
      }),
    )
    assert.isFalse(
      antigravitySignedIn({ exitCode: 1, stdout: "", stderr: "Error: authentication required" }),
    )
    assert.isUndefined(antigravitySignedIn({ exitCode: 2, stdout: "", stderr: "segfault" }))
  })
})

describe("antigravitySettingsProblem", () => {
  const path = "/home/me/.gemini/antigravity-cli/settings.json"

  it("lets settings through that keep Antigravity asking", () => {
    assert.isUndefined(antigravitySettingsProblem(undefined, path))
    assert.isUndefined(
      antigravitySettingsProblem(
        JSON.stringify({
          agentMode: "accept-edits",
          toolPermission: "request-review",
          permissions: { allow: ["read_file(src/)"], deny: ["command(rm)"] },
        }),
        path,
      ),
    )
  })

  it("names every setting that lets a call run without asking", () => {
    const problem = antigravitySettingsProblem(
      JSON.stringify({
        toolPermission: "always-proceed",
        permissions: { allow: ["command(npm run)", "read_file(docs/)", "mcp(linter/*)"] },
      }),
      path,
    )
    assert.include(problem, '"toolPermission": "always-proceed"')
    assert.include(problem, 'the allow rule "command(npm run)"')
    assert.include(problem, 'the allow rule "mcp(linter/*)"')
    assert.notInclude(problem, "read_file(docs/)")
    assert.include(problem, path)
    assert.include(
      antigravitySettingsProblem(JSON.stringify({ allowNonWorkspaceAccess: true }), path),
      '"allowNonWorkspaceAccess": true',
    )
  })

  it("does not guess at settings it cannot read", () => {
    assert.include(antigravitySettingsProblem("{ // comment", path), "could not read")
  })
})

describe("antigravityMcpTool", () => {
  it("names an MCP call by the server it was given", () => {
    const servers = ["humanity", "my_docs"]
    assert.deepStrictEqual(
      antigravityMcpTool(
        call({ title: "Run mcp_humanity_open_thread?", rawInput: { prompt: "Port it" } }),
        servers,
      ),
      { toolName: "mcp__humanity__open_thread", input: { prompt: "Port it" } },
    )
    assert.strictEqual(
      antigravityMcpTool(call({ title: "Running mcp_my_docs_search_all" }), servers)?.toolName,
      "mcp__my_docs__search_all",
    )
    assert.strictEqual(
      antigravityMcpTool(call({ name: "mcp_humanity_terminal_send" }), servers)?.toolName,
      "mcp__humanity__terminal_send",
    )
    assert.deepStrictEqual(
      antigravityMcpTool(
        call({
          name: "call_mcp_tool",
          rawInput: { ServerName: "my_docs", ToolName: "search_all", Arguments: { q: "acp" } },
        }),
        servers,
      ),
      { toolName: "mcp__my_docs__search_all", input: { q: "acp" } },
    )
    assert.deepStrictEqual(
      antigravityMcpTool(
        call({
          name: "call_mcp_tool",
          kind: "execute",
          title: "MCP Tool terminal_list",
          rawInput: { ServerName: "humanity", ToolName: "terminal_list", Arguments: {} },
        }),
        servers,
      ),
      { toolName: "mcp__humanity__terminal_list", input: {} },
    )
    assert.deepStrictEqual(
      antigravityMcpTool(
        call({
          name: "mcp_humanity_thread_send",
          title: "Run mcp_humanity_thread_send",
          rawInput: { prompt: "hi", thread_id: "abc", toolSummary: "Send thread message" },
        }),
        servers,
      ),
      { toolName: "mcp__humanity__thread_send", input: { prompt: "hi", thread_id: "abc" } },
    )
    assert.isUndefined(antigravityMcpTool(call({ title: "Run mcp_unknown_tool" }), servers))
    assert.isUndefined(antigravityMcpTool(call({ title: "npm test" }), servers))
  })
})

describe("applyReplacements", () => {
  it("replaces each target where it occurs once, keeping CRLF files CRLF", () => {
    assert.strictEqual(
      applyReplacements("a\r\nb\r\nc\r\n", [{ target: "b\nc", replacement: "B\nC" }]),
      "a\r\nB\r\nC\r\n",
    )
    assert.isUndefined(applyReplacements("x\nx\n", [{ target: "x", replacement: "y" }]))
    assert.isUndefined(applyReplacements("x\n", [{ target: "z", replacement: "y" }]))
  })
})

describe("antigravityEdit", () => {
  const cwd = "/work/repo"
  const read = files({ "/work/repo/src/app.ts": "one\ntwo\nthree\nfour\n" })

  it.effect("places a replaced snippet where it is in the file", () =>
    Effect.gen(function* () {
      const named = yield* antigravityEdit(
        call({
          kind: "edit",
          rawInput: { TargetContent: "three\n", ReplacementContent: "THREE\n" },
          content: [
            { type: "diff", path: "/work/repo/src/app.ts", oldText: "three\n", newText: "THREE\n" },
          ],
        }),
        cwd,
        read,
      )
      assert.deepStrictEqual(named, {
        toolName: "ApplyPatch",
        input: {
          changes: [
            {
              path: "/work/repo/src/app.ts",
              kind: "update",
              diff: "@@ -1,4 +1,4 @@\n one\n two\n-three\n+THREE\n four",
            },
          ],
        },
      })
    }),
  )

  it.effect("shows a written file against what it held, or as a new file", () =>
    Effect.gen(function* () {
      const written = yield* antigravityEdit(
        call({
          kind: "edit",
          rawInput: { TargetFile: "/work/repo/notes.md", CodeContent: "# Notes\n" },
        }),
        cwd,
        read,
      )
      assert.deepStrictEqual(written?.input, {
        changes: [{ path: "/work/repo/notes.md", kind: "add", diff: "# Notes\n" }],
      })

      const modernWrite = yield* antigravityEdit(
        call({
          kind: "edit",
          rawInput: { Path: "/work/repo/src/app.ts", Content: "five\n", Append: true },
        }),
        cwd,
        read,
      )
      assert.deepStrictEqual(modernWrite?.input, {
        changes: [
          {
            path: "/work/repo/src/app.ts",
            kind: "update",
            diff: "@@ -2,3 +2,4 @@\n two\n three\n four\n+five",
          },
        ],
      })

      const modernMultiEdit = yield* antigravityEdit(
        call({
          kind: "edit",
          rawInput: {
            Path: "/work/repo/src/app.ts",
            Edits: [
              { Target: "one\n", Replacement: "ONE\n" },
              { Target: "four\n", Replacement: "FOUR\n" },
            ],
          },
          content: [
            { type: "diff", path: "/work/repo/src/app.ts", oldText: "one\n", newText: "ONE\n" },
            { type: "diff", path: "/work/repo/src/app.ts", oldText: "four\n", newText: "FOUR\n" },
          ],
        }),
        cwd,
        read,
      )
      assert.deepStrictEqual(modernMultiEdit?.input, {
        changes: [
          {
            path: "/work/repo/src/app.ts",
            kind: "update",
            diff: "@@ -1,4 +1,4 @@\n-one\n+ONE\n two\n three\n-four\n+FOUR",
          },
        ],
      })
    }),
  )

  it.effect("never reads a file outside the session's folder", () =>
    Effect.gen(function* () {
      const named = yield* antigravityEdit(
        call({
          kind: "edit",
          content: [{ type: "diff", path: "/etc/hosts", oldText: "a\n", newText: "b\n" }],
        }),
        cwd,
        files({ "/etc/hosts": "a\n" }),
      )
      assert.deepStrictEqual(named?.input, {
        changes: [{ path: "/etc/hosts", kind: "update", diff: "@@ -1,1 +1,1 @@\n-a\n+b" }],
      })
    }),
  )

  it.effect("leaves an edit that shows nothing to its own name", () =>
    Effect.gen(function* () {
      assert.isUndefined(yield* antigravityEdit(call({ kind: "edit" }), cwd, read))
    }),
  )
})

describe("antigravityProfile", () => {
  const profile = antigravityProfile(() => Effect.succeed(undefined))({
    cwd: "/work/repo",
    mcpServers: ["humanity"],
    offersOpenThread: false,
  })

  it("holds the session in the mode that asks", () => {
    assert.strictEqual(profile.mode, "default")
    assert.deepStrictEqual(profile.settings, [{ id: "mode", value: "default" }])
  })

  it("treats interaction requests as questions", () => {
    assert.isTrue(profile.question?.(call({ toolCallId: "interaction_7" })))
    assert.isFalse(profile.question?.(call({ toolCallId: "call_7" })))
  })

  it("adds Humanity's instructions and eager MCP server in sessionMeta when supported", () => {
    assert.deepStrictEqual(profile.sessionMeta?.({}), {
      antigravity: { eagerMcpServers: ["humanity"] },
    })
    assert.isTrue(profile.steerPrompt)
    assert.deepStrictEqual(profile.forkMeta?.("step-9"), {
      jetbrains: { air: { fork: { messageId: "step-9" } } },
    })
    const fallback =
      typeof profile.instructionsInPrompt === "function"
        ? profile.instructionsInPrompt({})
        : profile.instructionsInPrompt
    assert.include(fallback ?? "", "running inside Humanity")
    const supported = {
      agentCapabilities: { _meta: { antigravity: { systemPrompt: { append: true } } } },
    }
    const meta = profile.sessionMeta?.(supported)
    const antigravity = meta?.["antigravity"] as {
      eagerMcpServers: ReadonlyArray<string>
      systemPrompt: { append: string }
    }
    assert.deepStrictEqual(antigravity.eagerMcpServers, ["humanity"])
    const append = antigravity.systemPrompt.append
    assert.include(append, "running inside Humanity")
    assert.notInclude(append, "open_thread")
    assert.isUndefined(
      typeof profile.instructionsInPrompt === "function"
        ? profile.instructionsInPrompt(supported)
        : undefined,
    )
  })
})

describe("antigravityPlanUsage", () => {
  it("keeps independent agy model families and windows, including untouched limits", () => {
    const groups = [
      {
        name: "Gemini models",
        buckets: [{ window: "5h", remaining_fraction: 0, reset_time: "2027-01-01T01:00:00Z" }],
      },
      {
        name: "Claude and GPT models",
        buckets: [
          { window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
          { window: "5h" },
        ],
      },
    ]
    const parse = (status: string) =>
      antigravityPlanUsage(JSON.stringify({ status, command: { name: "usage", data: { groups } } }))
    assert.deepStrictEqual(parse("SUCCESS"), {
      fiveHour: null,
      sevenDay: null,
      models: [
        { name: "Gemini 5-hour limit", utilization: 100, resetsAt: "2027-01-01T01:00:00.000Z" },
        { name: "Claude and GPT 7-day limit", utilization: 0, resetsAt: null },
      ],
    })
    assert.isUndefined(parse("FAILED"))
  })
  it("reads 5-hour and weekly quotas from agy usage JSON", () => {
    const plan = antigravityPlanUsage(
      JSON.stringify({
        quota: {
          "gemini-5h": {
            remaining_fraction: 0.78,
            reset_time: "2026-12-30T21:00:00Z",
          },
          "gemini-weekly": {
            remaining_fraction: 0.9378,
            reset_time: "2027-01-06T07:50:32Z",
          },
          "disabled-bucket": {
            remaining_fraction: 0,
            disabled: true,
          },
        },
      }),
    )
    assert.deepStrictEqual(plan, {
      fiveHour: { utilization: 22, resetsAt: "2026-12-30T21:00:00.000Z" },
      sevenDay: { utilization: 6.22, resetsAt: "2027-01-06T07:50:32.000Z" },
      models: [],
    })
  })

  it("normalizes epoch reset timestamps and ignores non-quota payloads", () => {
    const plan = antigravityPlanUsage(
      JSON.stringify({
        quotas: [
          {
            id: "claude-5h",
            display_name: "Claude (5h)",
            remaining_fraction: 1,
            reset_time: "1970-01-01T00:00:00Z",
          },
        ],
      }),
    )
    assert.deepStrictEqual(plan, {
      fiveHour: { utilization: 0, resetsAt: null },
      sevenDay: null,
      models: [],
    })
    assert.isUndefined(antigravityPlanUsage("{}"))
    assert.isUndefined(antigravityPlanUsage("not json"))
  })
})
