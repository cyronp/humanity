import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { assert, describe, it } from "@effect/vitest"
import { type ChatMessage, SessionId, type ToolCall } from "@humanity/contracts"
import { Effect } from "effect"
import { acpPlanTodos } from "../src/agent/AcpRunner.ts"
import { codexInstructions } from "../src/agent/CodexRunner.ts"
import {
  autonomyChangedNote,
  systemPromptAppend,
  workspaceContext,
} from "../src/agent/instructions.ts"
import { withMentions } from "../src/agent/mentions.ts"
import { formatThreadResult } from "../src/agent/threadResult.ts"

const sessionId = SessionId.make("s1")

const message = (content: ChatMessage["content"], createdAt: string): ChatMessage => ({
  id: createdAt,
  sessionId,
  content,
  createdAt,
})

const call = (toolName: string, input: unknown, status: ToolCall["status"]): ToolCall => ({
  id: toolName,
  sessionId,
  toolUseId: toolName,
  toolName,
  input,
  output: null,
  status,
  startedAt: "2026-12-14T10:00:02Z",
  finishedAt: null,
})

describe("a thread's workspace context", () => {
  const base = {
    autonomy: "accept_edits" as const,
    folder: "/home/me/.humanity/worktrees/p/s",
    branch: "humanity/s-fix",
    inWorktree: true,
    defaultBranch: "main",
    checks: ["lint", "test"],
    sensitivePaths: [".env", "secrets/"],
  }

  it("names the mode, the folder, the checks and the guarded paths", () => {
    const text = workspaceContext(base)
    assert.include(text, "Accept edits: file changes in your folder run without asking")
    assert.include(text, "a git worktree of this thread's own")
    assert.include(text, "on branch humanity/s-fix; the project's default branch is main")
    assert.include(text, "Checks: lint, test. Run them with run_checks")
    assert.include(text, "Sensitive files, asked about in every mode, even to read: .env, secrets/")
    assert.include(text, ".git/")
    assert.include(text, ".mcp.json")
  })

  it("warns that a shared checkout changes under the agent", () => {
    const text = workspaceContext({ ...base, inWorktree: false, checks: [], sensitivePaths: [] })
    assert.include(text, "Other threads may work in this folder too")
    assert.include(text, "Checks: the human set none")
    assert.notInclude(text, "Sensitive files")
  })

  it("names no branch and no checks for a thread without a project", () => {
    const text = workspaceContext({ ...base, noProject: true, branch: "", inWorktree: false })
    assert.include(text, "this thread has no project and no repository")
    assert.include(text, base.folder)
    assert.notInclude(text, "branch")
    assert.notInclude(text, "Checks:")
    assert.include(text, "Sensitive files")
  })

  it("says in every kind of thread that file changes stay in the folder", () => {
    for (const thread of [
      base,
      { ...base, autonomy: "auto" as const },
      { ...base, inWorktree: false },
      { ...base, noProject: true, branch: "", inWorktree: false },
    ]) {
      const text = workspaceContext(thread)
      assert.include(text, "File changes outside that folder wait for the human in every mode")
      assert.include(text, "scratch, notes or memory folder")
    }
  })

  it("reaches every provider's instructions", () => {
    const text = workspaceContext(base)
    assert.include(systemPromptAppend(false, text), "<humanity-workspace>")
    assert.include(codexInstructions(true, text), "<humanity-workspace>")
    assert.notInclude(systemPromptAppend(false), "<humanity-workspace>")
  })

  it("tells the agent the new mode", () => {
    assert.include(autonomyChangedNote("ask"), "Ask me: every file change")
    assert.include(autonomyChangedNote("auto"), "changed this thread's permissions")
  })
})

describe("an ACP plan", () => {
  it("becomes a todo list", () => {
    assert.deepStrictEqual(
      acpPlanTodos({
        sessionUpdate: "plan",
        entries: [
          { content: "Read the code", priority: "high", status: "completed" },
          { content: "Fix it", status: "in_progress" },
          { content: "Test it", status: "later" },
          { priority: "low" },
        ],
      }),
      [
        { content: "Read the code", status: "completed" },
        { content: "Fix it", status: "in_progress" },
        { content: "Test it", status: "pending" },
      ],
    )
    assert.isUndefined(acpPlanTodos({ sessionUpdate: "plan" }))
  })
})

describe("mentions", () => {
  it.effect("are listed for the agent when they are inside its folder", () =>
    Effect.gen(function* () {
      const root = mkdtempSync(join(tmpdir(), "humanity-mentions-"))
      mkdirSync(join(root, "src"))
      writeFileSync(join(root, "src", "a.ts"), "a")
      const said = yield* withMentions(root, {
        text: "Look at @src/a.ts",
        attachments: [],
        mentions: ["src/a.ts", "src", "missing.ts", "../outside.ts"],
      })
      assert.include(said.text, "<humanity-mentions>")
      assert.include(said.text, "- src/a.ts")
      assert.include(said.text, "- src/")
      assert.notInclude(said.text, "missing.ts")
      assert.notInclude(said.text, "outside.ts")
      const plain = yield* withMentions(root, { text: "hi", attachments: [] })
      assert.strictEqual(plain.text, "hi")
    }),
  )
})

describe("a thread's result without a reply", () => {
  it("sums up the calls its last turn ended on", () => {
    const text = formatThreadResult({
      title: "Fix",
      status: "idle",
      waitedOut: undefined,
      messages: [
        message({ _tag: "user", text: "Fix it" }, "2026-12-14T10:00:00Z"),
        message(
          {
            _tag: "assistant",
            parentToolUseId: null,
            blocks: [
              { _tag: "text", text: "Running the tests." },
              {
                _tag: "tool_use",
                toolUseId: "Bash",
                toolName: "Bash",
                input: { command: "npm test" },
              },
            ],
          },
          "2026-12-14T10:00:03Z",
        ),
      ],
      calls: [call("Bash", { command: "npm test" }, "failed")],
    })
    assert.include(text, "ended on tool calls, with no reply after them")
    assert.include(text, "Running the tests.")
    assert.include(text, "npm test")
    assert.include(text, "(failed)")
  })
})
