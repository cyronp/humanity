import {
  type Approval,
  type ChatMessage,
  type MessageContent,
  SessionId,
  type ToolCall,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  checksWork,
  formatWorked,
  itemOfMessage,
  phasesOf,
  phaseSummary,
  thoughtPreview,
  transcriptItems,
  turnOutcome,
  turnParts,
  workedMs,
} from "@/features/chat/turns"
import { latestProofTurn } from "@/features/session/proof"
import { editTotals } from "@/features/tools/edits"
import { said, stepStateOf } from "@/features/tools/registry"

const message = (id: string, content: MessageContent, createdAt = "2026-11-23T10:00:00.000Z") =>
  ({ id, sessionId: SessionId.make("s1"), content, createdAt }) satisfies ChatMessage

const tool = (toolUseId: string, toolName: string, input: unknown = {}) =>
  ({ _tag: "tool_use", toolUseId, toolName, input }) as const
const text = (value: string) => ({ _tag: "text", text: value }) as const
const thinking = (value: string) => ({ _tag: "thinking", text: value }) as const

const assistant = (
  id: string,
  blocks: ReadonlyArray<ReturnType<typeof tool | typeof text | typeof thinking>>,
  parentToolUseId: string | null = null,
) => message(id, { _tag: "assistant", blocks, parentToolUseId })

const result = (id: string, durationMs = 134_000, isError = false) =>
  message(id, {
    _tag: "result",
    subtype: isError ? "error_during_execution" : "success",
    isError,
    text: null,
    durationMs,
    numTurns: 3,
    costUsd: 0,
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
  })

describe("proof of work visibility", () => {
  const done = result("done")
  const changes = { done: { messageId: "done", files: 1, additions: 0, deletions: 2 } }
  const suites = [{ name: "validation", command: "make validate", autoRun: false }]
  const withCall = (
    toolName: string,
    command = "",
    status: ToolCall["status"] = "succeeded",
    output = "",
  ) => {
    const input = { command }
    const call: ToolCall = {
      id: "call",
      sessionId: done.sessionId,
      toolUseId: "t1",
      toolName,
      input,
      output: { toolUseId: "t1", content: output, isError: status === "failed" },
      status,
      startedAt: done.createdAt,
      finishedAt: done.createdAt,
    }
    return latestProofTurn(
      [assistant("a", [tool("t1", toolName, input)]), done],
      { t1: call },
      {},
      suites,
    )
  }

  it("shows recorded file changes and successful edits without a snapshot", () => {
    expect(latestProofTurn([done], {}, changes, [])).toBe(done)
    expect(withCall("Write")).toBe(done)
    expect(withCall("Edit", "", "failed")).toBeUndefined()
    expect(withCall("Edit", "", "denied")).toBeUndefined()
  })

  it("shows completed checks including failures, custom scripts and test commands", () => {
    expect(withCall("mcp__humanity__run_checks")).toBe(done)
    expect(withCall("mcp__humanity__run_checks", "", "failed", "test failed (exit 1)")).toBe(done)
    expect(withCall("PowerShell", "npm test", "failed")).toBe(done)
    expect(withCall("Bash", "make validate")).toBe(done)
    expect(withCall("mcp__humanity__terminal_open", "npx vitest run")).toBe(done)
  })

  it("ignores conversation, plans, exploration and checks that never ran", () => {
    expect(
      latestProofTurn([assistant("a", [text("Run npm test.")]), done], {}, {}, []),
    ).toBeUndefined()
    expect(withCall("mcp__humanity__propose_plan")).toBeUndefined()
    expect(withCall("Read")).toBeUndefined()
    expect(withCall("PowerShell", "Get-ChildItem tests")).toBeUndefined()
    expect(withCall("Bash", "git status")).toBeUndefined()
    expect(withCall("Bash", "npm test", "denied")).toBeUndefined()
    expect(withCall("mcp__humanity__run_checks", "", "failed", "No check ran.")).toBeUndefined()
  })

  it("does not carry earlier evidence into a follow-up or a delayed check notification", () => {
    const earlier = assistant("a", [tool("t1", "Bash")])
    const calls = {
      t1: { status: "succeeded", toolName: "Bash", input: { command: "npm test" } } as ToolCall,
    }
    const question = message("q", { _tag: "user", text: "What changed?" })
    const delayed = message("late", { _tag: "checks", trigger: "auto", results: [] })
    expect(latestProofTurn([earlier, done, question], calls, changes, [])).toBeUndefined()
    expect(
      latestProofTurn([earlier, done, result("next"), delayed], calls, changes, []),
    ).toBeUndefined()
  })
})

describe("transcriptItems", () => {
  it("puts everything from the human's message to the turn's result into one turn", () => {
    const items = transcriptItems([
      message("u1", { _tag: "user", text: "fix it" }, "2026-11-23T10:00:00.000Z"),
      message("i1", { _tag: "system_init", model: "opus", tools: [], skills: [], mcpServers: [] }),
      assistant("a1", [tool("t1", "Read")]),
      message("r1", { _tag: "tool_results", results: [], parentToolUseId: null }),
      assistant("a2", [text("Done.")]),
      result("x1"),
      message("u2", { _tag: "user", text: "thanks" }, "2026-11-23T10:05:00.000Z"),
      assistant("a3", [text("You're welcome.")]),
    ])
    expect(items.map((item) => [item._tag, item.id])).toEqual([
      ["message", "u1"],
      ["turn", "i1"],
      ["message", "u2"],
      ["turn", "a3"],
    ])
    const [, first, , second] = items
    expect(first?._tag === "turn" && first.messages.map((each) => each.id)).toEqual([
      "i1",
      "a1",
      "a2",
      "x1",
    ])
    expect(second?._tag === "turn" && second.startedAt).toBe("2026-11-23T10:05:00.000Z")
  })

  it("times a turn the agent started by itself from its own first message", () => {
    const items = transcriptItems([
      message("u1", { _tag: "user", text: "go" }, "2026-11-23T10:00:00.000Z"),
      assistant("a1", [text("Started.")]),
      result("x1"),
      message(
        "a2",
        { _tag: "assistant", blocks: [text("It ended.")], parentToolUseId: null },
        "2026-11-23T10:09:00.000Z",
      ),
    ])
    const own = items.at(-1)
    expect(own?._tag === "turn" && own.startedAt).toBe("2026-11-23T10:09:00.000Z")
  })

  it("keeps a background sub-agent's steps in the turn that started it", () => {
    const items = transcriptItems([
      message("u1", { _tag: "user", text: "go" }),
      assistant("a1", [tool("agent", "Agent")]),
      result("x1"),
      assistant("s1", [tool("inner", "Agent")], "agent"),
      assistant("s2", [tool("read", "Read")], "inner"),
      message("u2", { _tag: "user", text: "and?" }),
      assistant("a2", [text("Still going.")]),
      assistant("s3", [tool("late", "Read")], "agent"),
    ])
    expect(items.map((item) => item.id)).toEqual(["u1", "a1", "u2", "a2"])
    const [, first] = items
    expect(first?._tag === "turn" && first.messages.map((each) => each.id)).toEqual([
      "a1",
      "x1",
      "s1",
      "s2",
      "s3",
    ])
  })

  it("keeps a notice in its place, splitting the turn around it", () => {
    const items = transcriptItems([
      message("u1", { _tag: "user", text: "go" }),
      assistant("a1", [tool("t1", "Bash")]),
      message("n1", { _tag: "notice", level: "warning", text: "Heads up" }),
      assistant("a2", [text("Done.")]),
      result("x1"),
    ])
    expect(items.map((item) => item.id)).toEqual(["u1", "a1", "n1", "a2"])
  })

  it("finds the item each message is shown in", () => {
    const items = transcriptItems([
      message("u1", { _tag: "user", text: "go" }),
      assistant("a1", [tool("t1", "Bash")]),
      result("x1"),
    ])
    const owners = itemOfMessage(items)
    expect(owners.get("u1")).toBe("u1")
    expect(owners.get("x1")).toBe("a1")
  })
})

describe("turnParts", () => {
  it("keeps the text after the last tool call as the reply, and the rest as steps", () => {
    const parts = turnParts([
      assistant("a1", [thinking("plan"), text("Looking."), tool("t1", "Read")]),
      assistant("a2", [thinking("ok"), text("All good."), text("  ")]),
      result("x1"),
    ])
    expect(parts.reply).toEqual([text("All good.")])
    expect(parts.steps.map((step) => step._tag)).toEqual(["thinking", "text", "tool", "thinking"])
    expect(parts.result?.durationMs).toBe(134_000)
  })

  it("makes every text the reply when the agent called no tool", () => {
    const parts = turnParts([assistant("a1", [thinking("hm"), text("Hi."), text("Bye.")])])
    expect(parts.reply).toEqual([text("Hi."), text("Bye.")])
    expect(parts.steps.map((step) => step._tag)).toEqual(["thinking"])
  })

  it("files a sub-agent's work under the call that started it", () => {
    const parts = turnParts([
      assistant("a1", [tool("t1", "Task")]),
      assistant("a2", [tool("t2", "Read"), text("found it")], "t1"),
      assistant("a3", [text("Done.")]),
    ])
    expect(parts.steps).toHaveLength(1)
    expect(parts.subagents.get("t1")?.map((step) => step._tag)).toEqual(["tool", "text"])
    expect(parts.reply).toEqual([text("Done.")])
  })
})

describe("phasesOf", () => {
  it("groups consecutive calls of one kind, keeping what the agent said between them", () => {
    const { steps } = turnParts([
      assistant("a1", [
        thinking("plan"),
        tool("t1", "Read"),
        tool("t2", "Grep"),
        text("Now edit."),
        tool("t3", "Edit"),
        tool("t4", "Write"),
        tool("t5", "Bash"),
        thinking("failed"),
        tool("t6", "mcp__linear__get_issue"),
        tool("t7", "mcp__linear__list_issues"),
        tool("t8", "Bash"),
      ]),
    ])
    expect(phasesOf(steps).map((phase) => [phase.kind, phase.steps.length])).toEqual([
      ["explore", 3],
      ["notes", 1],
      ["edit", 2],
      ["run", 2],
      ["integration", 2],
      ["run", 1],
    ])
  })

  it("splits a group where the agent said something", () => {
    const { steps } = turnParts([
      assistant("a1", [tool("t1", "Read"), text("Found it."), thinking("hm"), tool("t2", "Read")]),
    ])
    expect(phasesOf(steps).map((phase) => phase.steps.map((step) => step._tag))).toEqual([
      ["tool"],
      ["text"],
      ["thinking", "tool"],
    ])
  })

  it("groups an integration's calls by its server, and Humanity's own calls never", () => {
    const { steps } = turnParts([
      assistant("a1", [
        tool("t1", "mcp__linear__get_issue"),
        tool("t2", "mcp__figma__get_file"),
        tool("t3", "mcp__humanity__thread_list"),
        tool("t4", "mcp__humanity__thread_list"),
      ]),
    ])
    expect(phasesOf(steps).map((phase) => [phase.kind, phase.server])).toEqual([
      ["integration", "linear"],
      ["integration", "figma"],
      ["other", undefined],
      ["other", undefined],
    ])
  })

  it("keeps thoughts before any call as notes", () => {
    const { steps } = turnParts([assistant("a1", [thinking("hm"), text("Hi.")])])
    expect(phasesOf(steps).map((phase) => phase.kind)).toEqual(["notes"])
  })
})

describe("phaseSummary", () => {
  const phaseOf = (...blocks: Array<ReturnType<typeof tool>>) => {
    const [phase] = phasesOf(turnParts([assistant("a1", blocks)]).steps)
    if (phase === undefined) throw new Error("no phase")
    return phase
  }

  it("counts what an exploring phase read and searched", () => {
    const phase = phaseOf(tool("t1", "Read"), tool("t2", "Read"), tool("t3", "Grep"))
    expect(phaseSummary(phase)).toEqual({ verb: "Explored", object: "2 files, 1 search" })
  })

  it("names up to two files an editing phase changed, then counts them", () => {
    const edits = ["a.ts", "a.ts", "b.ts", "c.ts"].map((name, index) =>
      tool(`t${index}`, "Edit", { file_path: `C:\\repo\\src\\${name}` }),
    )
    expect(phaseSummary(phaseOf(...edits.slice(0, 2)))).toEqual({ verb: "Edited", object: "a.ts" })
    expect(phaseSummary(phaseOf(...edits.slice(0, 3))).object).toBe("a.ts and b.ts")
    expect(phaseSummary(phaseOf(...edits)).object).toBe("3 files")
  })

  it("counts commands and an integration's calls", () => {
    expect(phaseSummary(phaseOf(tool("t1", "Bash"), tool("t2", "Bash")))).toEqual({
      verb: "Ran",
      object: "2 commands",
    })
    expect(
      phaseSummary(phaseOf(tool("t1", "mcp__linear__a"), tool("t2", "mcp__linear__b"))),
    ).toEqual({ verb: "Used", object: "linear 2 times" })
  })
})

describe("thoughtPreview", () => {
  it("takes the first line that says something, without its markdown", () => {
    expect(thoughtPreview("\n\n**Checking `rangeOf` callers**\n\nThere are three.")).toBe(
      "Checking rangeOf callers",
    )
    expect(thoughtPreview("## Plan\n- one")).toBe("Plan")
    expect(thoughtPreview("a - b # c")).toBe("a - b # c")
    expect(thoughtPreview("  ")).toBe("")
  })
})

describe("stepStateOf", () => {
  const call = (status: ToolCall["status"]) => ({ status }) as ToolCall
  const asking = {
    _tag: "confirmation",
    confirmation: { status: "pending" },
  } as Approval

  it("tells a running step from one that waits for the human or was cut off", () => {
    expect(stepStateOf(call("running"), undefined, true)).toBe("running")
    expect(stepStateOf(undefined, undefined, true)).toBe("running")
    expect(stepStateOf(call("running"), asking, true)).toBe("waiting")
    expect(stepStateOf(call("running"), undefined, false)).toBe("stopped")
    expect(stepStateOf(call("failed"), asking, true)).toBe("failed")
  })

  it("only says a step happened when it did", () => {
    const words = { doing: "Editing", done: "Edited", asked: "Edit" }
    expect(
      (["running", "succeeded", "waiting", "denied", "failed", "stopped"] as const).map((state) =>
        said(state, words),
      ),
    ).toEqual(["Editing", "Edited", "Edit", "Edit", "Edit", "Edit"])
  })
})

describe("editTotals", () => {
  const edit = (before: string, after: string) => ({
    toolName: "Edit",
    input: { old_string: before, new_string: after },
    approval: undefined,
  })

  it("adds up the lines of every edit", () => {
    expect(editTotals([edit("a\n", "b\n"), edit("a\n", "a\nb\n")])).toEqual({
      added: 2,
      removed: 1,
    })
  })

  it("gives no total when one edit's lines aren't known", () => {
    const write = { toolName: "Write", input: { content: "a" }, approval: undefined }
    expect(editTotals([edit("a\n", "b\n"), write])).toBeUndefined()
    expect(editTotals([])).toBeUndefined()
  })
})

describe("turnOutcome", () => {
  const step = (toolUseId: string, toolName: string, input: unknown) =>
    ({ _tag: "tool", toolUseId, toolName, input }) as const
  const edit = (id: string, path: string) =>
    step(id, "Edit", { file_path: path, old_string: "a\n", new_string: "b\n" })
  const run = (id: string, command: string) => step(id, "Bash", { command })
  const outcome = (
    steps: Parameters<typeof turnOutcome>[0],
    failed: ReadonlyArray<string> = [],
    changes?: Parameters<typeof turnOutcome>[2],
    comments: Readonly<Record<string, number>> = {},
  ) =>
    turnOutcome(
      steps,
      (tool) => (failed.includes(tool.toolUseId) ? "failed" : "succeeded"),
      changes,
      () => undefined,
      (tool) => comments[tool.toolUseId] ?? 0,
    )

  it("counts each edited file once and leaves out edits that did not happen", () => {
    const steps = [edit("e1", "a.ts"), edit("e2", "a.ts"), edit("e3", "b.ts")]
    expect(outcome(steps, ["e3"])).toMatchObject({ files: 1, lines: { added: 2, removed: 2 } })
  })

  it("trusts the changes recorded for the turn over its edits", () => {
    const changes = { messageId: "m", files: 3, additions: 11, deletions: 1 }
    expect(outcome([edit("e1", "a.ts")], [], changes)).toMatchObject({
      files: 3,
      lines: { added: 11, removed: 1 },
      otherwise: undefined,
    })
  })

  it("reports the last check, not the last command", () => {
    const steps = [run("r1", "npm test"), run("r2", "npm run lint"), run("r3", "git status")]
    expect(outcome(steps).check).toMatchObject({ tool: { toolUseId: "r2" }, passed: true })
    expect(outcome(steps, ["r2"]).check?.passed).toBe(false)
  })

  it("adds up the comments left on the changes, and leaves out calls that failed", () => {
    const review = (id: string) => step(id, "mcp__humanity__comment_on_changes", {})
    const steps = [run("r1", "git diff"), review("c1"), review("c2"), review("c3")]
    expect(outcome(steps, ["c3"], undefined, { c1: 2, c2: 1, c3: 5 })).toMatchObject({
      comments: 3,
      otherwise: undefined,
    })
    expect(outcome(steps).otherwise).toBe("Ran 1 command")
  })

  it("says what else the agent did when it changed and checked nothing", () => {
    expect(outcome([run("r1", "git status"), run("r2", "ls")]).otherwise).toBe("Ran 2 commands")
    expect(outcome([step("s1", "Read", {}), step("s2", "Grep", {})]).otherwise).toBe(
      "Explored 1 file, 1 search",
    )
    expect(outcome([step("s1", "mcp__linear__get_issue", {})]).otherwise).toBe("1 step")
    expect(outcome([]).otherwise).toBeUndefined()
  })

  it("tells a check from other commands", () => {
    const checks = ["npm test -- src", "npx vitest run", "pnpm run test:e2e", "cd app && tsc"]
    expect(checks.filter(checksWork)).toEqual(checks)
    const others = ["git commit -m 'fix the test'", "cat test.ts", "ls src/tests", "mkdir build"]
    expect(others.filter(checksWork)).toEqual([])
  })
})

describe("formatWorked", () => {
  it("says how long the agent worked in seconds, minutes and hours", () => {
    expect(formatWorked(400)).toBe("0s")
    expect(formatWorked(12_300)).toBe("12s")
    expect(formatWorked(134_000)).toBe("2m 14s")
    expect(formatWorked(120_000)).toBe("2m")
    expect(formatWorked(3_780_000)).toBe("1h 3m")
  })
})

describe("workedMs", () => {
  it("takes the result's duration, else the time from the human's message to the last one", () => {
    const messages = [assistant("a1", [text("hi")])]
    expect(workedMs("2026-11-23T10:00:00.000Z", messages, undefined)).toBe(0)
    const later = [
      message(
        "a1",
        { _tag: "assistant", blocks: [], parentToolUseId: null },
        "2026-11-23T10:01:30.000Z",
      ),
    ]
    expect(workedMs("2026-11-23T10:00:00.000Z", later, undefined)).toBe(90_000)
    const parts = turnParts([result("x1", 5000)])
    expect(workedMs("2026-11-23T10:00:00.000Z", later, parts.result)).toBe(5000)
  })
})
