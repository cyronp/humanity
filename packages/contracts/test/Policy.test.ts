import { describe, expect, it } from "vitest"
import {
  applyAutonomy,
  asksBeforeChecks,
  AUTO_TOOLS,
  type Autonomy,
  calledTool,
  DEFAULT_AUTONOMY,
  formatOpenedThread,
  isTerminalToolName,
  OPEN_THREAD_TOOL,
  openedThreadIn,
  PLAN_TOOL,
  TERMINAL_TOOLS,
  parseMcpToolName,
  stricterAutonomy,
  parseThreadHref,
  ProjectId,
  REVIEW_TOOLS,
  SessionId,
  threadHref,
  toolMode,
} from "../src/index.ts"

describe("calledTool", () => {
  const through = (input: unknown) => calledTool("mcp__humanity__tool_call", input)

  it("is the tool a call through tool_call is for", () => {
    expect(through({ name: "pr_create", arguments: { title: "Fix" } })).toEqual({
      toolName: "mcp__humanity__pr_create",
      input: { title: "Fix" },
    })
    expect(through({ name: "pr_status" }).input).toEqual({})
    expect(through({ name: "pr_create", arguments: '{"title":"Fix"}' }).input).toEqual({
      title: "Fix",
    })
  })

  it("leaves every other call as it came", () => {
    for (const input of [{}, { name: "tool_call" }, { name: "unheard_of" }, "text", null]) {
      expect(through(input)).toEqual({ toolName: "mcp__humanity__tool_call", input })
    }
    const other = { name: "pr_create", arguments: {} }
    expect(calledTool("mcp__other__tool_call", other)).toEqual({
      toolName: "mcp__other__tool_call",
      input: other,
    })
  })
})

describe("toolMode", () => {
  it("lets reads and the agent's own bookkeeping run in every thread", () => {
    for (const tool of ["Read", "Glob", "Grep", "TodoWrite", "Skill"]) {
      expect(toolMode(tool)).toBe("auto")
    }
    expect(AUTO_TOOLS).toContain("Read")
  })

  it("lets the agent keep its to-do list in every thread, but not stop a task", () => {
    for (const tool of ["TaskCreate", "TaskUpdate", "TaskList", "TaskGet"]) {
      expect(applyAutonomy("ask", toolMode(tool))).toBe("auto")
      expect(AUTO_TOOLS).toContain(tool)
    }
    expect(applyAutonomy("ask", toolMode("TaskStop"))).toBe("confirm")
  })

  it("lets the agent comment on the changes in every thread, since nothing leaves Humanity", () => {
    for (const tool of REVIEW_TOOLS) expect(applyAutonomy("ask", toolMode(tool))).toBe("auto")
    expect(REVIEW_TOOLS).toEqual([
      "mcp__humanity__comment_on_changes",
      "mcp__humanity__resolve_comments",
    ])
  })

  it("treats file-mutating built-ins as file changes", () => {
    expect(toolMode("Edit")).toBe("review")
    expect(toolMode("Write")).toBe("review")
    expect(toolMode("NotebookEdit")).toBe("review")
  })

  it("treats a Codex patch as a file change and a Codex command as any shell command", () => {
    expect(toolMode("ApplyPatch")).toBe("review")
    expect(applyAutonomy("accept_edits", toolMode("ApplyPatch"))).toBe("auto")
    expect(toolMode("Bash")).toBe("confirm")
    expect(toolMode("McpRequest")).toBe("confirm")
  })

  it("treats everything else as a call to allow or deny", () => {
    expect(toolMode("Bash")).toBe("confirm")
    expect(toolMode("PowerShell")).toBe("confirm")
    expect(toolMode("Task")).toBe("confirm")
    expect(toolMode("WebFetch")).toBe("confirm")
    expect(toolMode("mcp__github__create_issue")).toBe("confirm")
  })

  it("passes the terminal tools through to Humanity, which decides what they type", () => {
    expect(TERMINAL_TOOLS).toEqual([
      "mcp__humanity__terminal_list",
      "mcp__humanity__terminal_read",
      "mcp__humanity__terminal_send",
      "mcp__humanity__terminal_wait",
      "mcp__humanity__terminal_open",
      "mcp__humanity__terminal_close",
      "mcp__humanity__terminal_restart",
    ])
    for (const tool of TERMINAL_TOOLS) expect(toolMode(tool)).toBe("auto")
    expect(isTerminalToolName("terminal_send")).toBe(true)
    expect(isTerminalToolName("open_thread")).toBe(false)
    expect(toolMode("mcp__other__terminal_send")).toBe("confirm")
  })

  it("never takes an unknown tool, or a longer name, for one that runs by itself", () => {
    expect(toolMode("SomeFutureTool")).toBe("confirm")
    expect(toolMode("ReadSecrets")).toBe("confirm")
  })
})

describe("parseMcpToolName", () => {
  it("splits server and tool", () => {
    expect(parseMcpToolName("mcp__github__create_issue")).toEqual({
      server: "github",
      tool: "create_issue",
    })
  })

  it("keeps double underscores inside the tool name", () => {
    expect(parseMcpToolName("mcp__srv__a__b")).toEqual({ server: "srv", tool: "a__b" })
  })

  it("returns undefined for built-in tools", () => {
    expect(parseMcpToolName("Bash")).toBeUndefined()
    expect(parseMcpToolName("mcp__broken")).toBeUndefined()
  })
})

describe("open_thread", () => {
  it("runs without asking in every thread, unlike other MCP tools", () => {
    expect(OPEN_THREAD_TOOL).toBe("mcp__humanity__open_thread")
    expect(toolMode(OPEN_THREAD_TOOL)).toBe("auto")
    expect(toolMode("mcp__humanity__other")).toBe("confirm")
  })

  const thread = {
    sessionId: SessionId.make("s1"),
    projectId: ProjectId.make("p1"),
    title: "Fix [login]",
    provider: "claude-code" as const,
    model: "opus",
    effort: "high" as const,
  }

  it("tells the agent what runs and gives it the link to put in its reply", () => {
    expect(formatOpenedThread(thread)).toBe(
      [
        'Opened the thread "Fix [login]" on Claude Code, opus, high effort. It is working now.',
        "When you tell the human about it, link to it inline in your sentence, with exactly this markdown: [Fix \\[login\\]](/projects/p1/sessions/s1)",
        "Humanity shows that link as the project's icon and the thread's title, so add no id, path or separate link.",
        'To wait for it to finish, or to read what it did, call thread_result with thread_id "s1". thread_diff shows its changes, thread_send gives it a follow-up once it stopped, thread_cancel stops it.',
      ].join("\n"),
    )
    expect(
      formatOpenedThread({ ...thread, provider: "kiro", model: null, effort: null }),
    ).toContain("on Kiro, the default model. It")
  })

  it("recognises a link to a thread, and no other link", () => {
    const target = { projectId: "p1", sessionId: "s1" }
    expect(parseThreadHref(threadHref("p1", "s1"))).toEqual(target)
    expect(parseThreadHref("http://127.0.0.1:7420/projects/p1/sessions/s1/")).toEqual(target)
    expect(parseThreadHref(threadHref("a b", "c/d"))).toEqual({
      projectId: "a b",
      sessionId: "c/d",
    })
    expect(parseThreadHref("/projects/p1")).toBeUndefined()
    expect(parseThreadHref("/projects/p1/sessions/s1/extra")).toBeUndefined()
    expect(parseThreadHref("https://example.com/docs")).toBeUndefined()
    expect(parseThreadHref("/projects/%E0%A4%A/sessions/s1")).toBeUndefined()
  })

  it("finds the opened thread in open_thread's result", () => {
    const text = formatOpenedThread({
      sessionId: SessionId.make("s 1"),
      projectId: ProjectId.make("p1"),
      title: "Fix [it]",
      provider: "codex",
      model: null,
      effort: null,
    })
    expect(openedThreadIn(text)).toEqual({ projectId: "p1", sessionId: "s 1" })
    expect(openedThreadIn("No thread was opened: the prompt is empty.")).toBeUndefined()
  })

  it("reads a thread link the way the markdown regex did, and no further", () => {
    expect(
      openedThreadIn("see [a](/projects/p1/sessions/s1) and [b](/projects/p2/sessions/s2)"),
    ).toEqual({ projectId: "p1", sessionId: "s1" })
    expect(openedThreadIn("[a](/projects/ x) then [b](/projects/p2/sessions/s2)")).toEqual({
      projectId: "p2",
      sessionId: "s2",
    })
    expect(openedThreadIn("[a](/projects/)")).toBeUndefined()
    expect(openedThreadIn("[a](/projects/) [b](/projects/p3/sessions/s3)")).toEqual({
      projectId: "p3",
      sessionId: "s3",
    })
    expect(openedThreadIn("[a](/projects/p1/sessions/s1")).toBeUndefined()
    expect(openedThreadIn("[a](/projects/](/projects/p1/sessions/s1)")).toBeUndefined()
  })

  it("takes linear time on text made to make a regular expression backtrack", () => {
    const started = performance.now()
    expect(openedThreadIn("](/projects/".repeat(200_000))).toBeUndefined()
    expect(openedThreadIn(`${"](/projects/".repeat(100_000)} `)).toBeUndefined()
    expect(performance.now() - started).toBeLessThan(1_000)
  })
})

describe("applyAutonomy", () => {
  const modes = ["auto", "review", "confirm"] as const

  it("ask leaves the tool's mode as it is", () => {
    for (const mode of modes) expect(applyAutonomy("ask", mode)).toBe(mode)
  })

  it("accept_edits lets file changes through and nothing else", () => {
    expect(modes.map((mode) => applyAutonomy("accept_edits", mode))).toEqual([
      "auto",
      "auto",
      "confirm",
    ])
  })

  it("auto lets everything through", () => {
    expect(modes.map((mode) => applyAutonomy("auto", mode))).toEqual(["auto", "auto", "auto"])
  })

  it("plan refuses file changes and asks about everything else that is not a read", () => {
    expect(modes.map((mode) => applyAutonomy("plan", mode))).toEqual(["auto", "refuse", "confirm"])
    for (const tool of ["Edit", "Write", "NotebookEdit", "ApplyPatch"])
      expect(applyAutonomy("plan", toolMode(tool))).toBe("refuse")
    for (const tool of ["Bash", "TerminalSend", "mcp__github__create_issue", "NeverSeenBefore"])
      expect(applyAutonomy("plan", toolMode(tool))).toBe("confirm")
    for (const tool of ["Read", "Grep", PLAN_TOOL])
      expect(applyAutonomy("plan", toolMode(tool))).toBe("auto")
  })

  it("asks before running the checks in the modes that ask about commands", () => {
    expect(
      ["plan", "ask", "accept_edits", "auto"].map((mode) => asksBeforeChecks(mode as Autonomy)),
    ).toEqual([true, true, false, false])
  })

  it("is what a thread starts with unless a default says otherwise", () => {
    expect(DEFAULT_AUTONOMY).toBe("auto")
  })
})

describe("stricterAutonomy", () => {
  it("keeps the mode that asks about more", () => {
    expect(stricterAutonomy("auto", "ask")).toBe("ask")
    expect(stricterAutonomy("ask", "accept_edits")).toBe("ask")
    expect(stricterAutonomy("accept_edits", "auto")).toBe("accept_edits")
    expect(stricterAutonomy("auto", "auto")).toBe("auto")
    for (const other of ["ask", "accept_edits", "auto"] as const) {
      expect(stricterAutonomy(other, "plan")).toBe("plan")
      expect(stricterAutonomy("plan", other)).toBe("plan")
    }
  })
})
