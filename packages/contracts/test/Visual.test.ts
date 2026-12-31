import { Result } from "effect"
import { describe, expect, it } from "vitest"
import {
  type AssistantBlock,
  changeOf,
  formatNumber,
  formatValue,
  humanityTool,
  type KeyNumber,
  PLAN_TOOL,
  readVisual,
  replyText,
  splitReply,
  SUGGEST_TOOL,
  toolMode,
  VISUAL_TOOLS,
  type VisualToolName,
  visualIn,
  visualText,
} from "../src/index.ts"

const chart = {
  title: "First load",
  type: "line",
  labels: ["Mon", "Tue"],
  series: [{ name: "p50", values: [980, 412] }],
  unit: "ms",
  source: "npm run bench",
}

const comparison = {
  title: "Where to cache",
  options: ["SQLite", "Redis"],
  rows: [{ label: "New service", values: ["No", "Yes"] }],
  recommended: "SQLite",
  reason: "Nothing new to run.",
}

const problemOf = (tool: VisualToolName, input: unknown) => {
  const read = readVisual(tool, input)
  return Result.isFailure(read) ? read.failure : undefined
}

const textOf = (tool: VisualToolName, input: unknown) => {
  const visual = visualIn(humanityTool(tool), input)
  return visual === undefined ? undefined : visualText(visual)
}

describe("the visual tools", () => {
  it("draw in every thread without asking, and only under Humanity's own names", () => {
    expect(VISUAL_TOOLS).toEqual([
      "mcp__humanity__show_chart",
      "mcp__humanity__show_numbers",
      "mcp__humanity__show_comparison",
      "mcp__humanity__show_timeline",
      "mcp__humanity__show_page",
    ])
    for (const tool of VISUAL_TOOLS) expect(toolMode(tool)).toBe("auto")
    expect(toolMode("mcp__other__show_chart")).toBe("confirm")
    expect(visualIn("mcp__other__show_chart", chart)).toBeUndefined()
  })

  it("takes a page with a height the chat has room for", () => {
    const page = { title: "Two layouts", html: "<main>A</main>" }
    expect(problemOf("show_page", page)).toBeUndefined()
    expect(problemOf("show_page", { ...page, height: 480 })).toBeUndefined()
    expect(problemOf("show_page", { ...page, height: 5_000 })).toBeDefined()
    expect(problemOf("show_page", { ...page, html: " " })).toContain("must not be blank")
  })

  it("say what to fix, every problem at once", () => {
    expect(problemOf("show_chart", chart)).toBeUndefined()
    expect(problemOf("show_chart", { ...chart, series: [{ name: "p50", values: [1] }] })).toContain(
      '"p50" has 1 values for 2 labels',
    )
    const several = problemOf("show_chart", { ...chart, title: " ", type: "pie" })
    expect(several).toContain('["title"]')
    expect(several).toContain('["type"]')
    expect(problemOf("show_comparison", { ...comparison, recommended: "Memcached" })).toContain(
      "SQLite, Redis",
    )
    expect(
      problemOf("show_comparison", { ...comparison, rows: [{ label: "x", values: ["No"] }] }),
    ).toContain("one value per option")
  })

  it("refuse a number that is none, a chart of one point and too many bars", () => {
    const bars = (count: number) => ({
      ...chart,
      type: "bar",
      labels: Array.from({ length: count }, (_, index) => `b${index}`),
      series: [{ name: "a", values: Array.from({ length: count }, () => 1) }],
    })
    expect(
      problemOf("show_chart", { ...chart, series: [{ name: "a", values: [Infinity, 1] }] }),
    ).toBeDefined()
    expect(problemOf("show_chart", bars(1))).toBeDefined()
    expect(problemOf("show_chart", bars(40))).toBeUndefined()
    expect(problemOf("show_chart", bars(41))).toContain("at most 40 bars")
  })

  it("take null for what is left out, and drop fields they do not know", () => {
    const visual = visualIn(humanityTool("show_chart"), {
      ...chart,
      unit: null,
      html: "<script>alert(1)</script>",
    })
    expect(visual?.data).not.toHaveProperty("html")
  })
})

describe("visualText", () => {
  it("writes a chart as a table with its source", () => {
    expect(textOf("show_chart", chart)).toBe(
      [
        "**First load**",
        "",
        "|  | p50 |",
        "| --- | --- |",
        "| Mon | 980 ms |",
        "| Tue | 412 ms |",
        "",
        "Source: npm run bench",
      ].join("\n"),
    )
  })

  it("keeps a cell's own bars and line breaks from breaking the table", () => {
    const text = textOf("show_comparison", {
      ...comparison,
      rows: [{ label: "Type", values: ["a | b", "one\ntwo"] }],
    })
    expect(text).toContain("| Type | a \\| b | one two |")
    expect(text).toContain("Recommended: SQLite. Nothing new to run.")
  })

  it("writes a timeline as a checklist", () => {
    expect(
      textOf("show_timeline", {
        title: "Plan",
        steps: [
          { title: "Build", status: "done", when: "today" },
          { title: "Ship", status: "blocked", detail: "Needs an OK" },
        ],
      }),
    ).toBe("**Plan**\n\n- [x] Build (today)\n- [ ] (blocked) Ship: Needs an OK")
  })
})

describe("numbers", () => {
  it("formats values with the unit where it is read", () => {
    expect(formatValue(1240, "ms")).toBe("1,240 ms")
    expect(formatValue(81.5, "%")).toBe("81.5%")
    expect(formatValue(-3, "$")).toBe("−$3")
    expect(formatValue(3, null)).toBe("3")
    expect(formatNumber(0.00421)).toBe("0.00421")
    expect(formatNumber(1_250_000, true)).toBe("1.3M")
  })

  const change = (number: Omit<KeyNumber, "label">) => changeOf({ label: "x", ...number })

  it("works out the change and whether it is good", () => {
    expect(change({ value: 412 })).toBeUndefined()
    expect(change({ value: 412, before: 980, better: "lower" })).toEqual({
      text: "−58%",
      direction: "down",
      verdict: "better",
    })
    expect(change({ value: 7, before: 6, better: "lower" })?.verdict).toBe("worse")
    expect(change({ value: 7, before: 6 })?.verdict).toBe("neutral")
    expect(change({ value: 6, before: 6 })?.text).toBe("No change")
  })

  it("counts percentages in points, and a start from zero in the unit", () => {
    expect(change({ value: 84, before: 81.5, unit: "%" })?.text).toBe("+2.5 pts")
    expect(change({ value: 12, before: 0, unit: "ms" })?.text).toBe("+12 ms")
  })
})

describe("splitReply", () => {
  const text = (value: string): AssistantBlock => ({ _tag: "text", text: value })
  const call = (toolUseId: string, toolName: string, input: unknown = {}): AssistantBlock => ({
    _tag: "tool_use",
    toolUseId,
    toolName,
    input,
  })

  it("keeps visuals in the reply, with the text around them", () => {
    const { work, reply } = splitReply([
      text("Measuring."),
      call("t1", "Bash"),
      text("It is faster."),
      call("t2", humanityTool("show_chart"), chart),
      text("Ship it?"),
    ])
    expect(work.map((block) => block._tag)).toEqual(["text", "tool_use"])
    expect(reply.map((part) => part._tag)).toEqual(["text", "visual", "text"])
    expect(replyText(reply)).toMatch(/^It is faster\.\n\n\*\*First load\*\*[\s\S]*\n\nShip it\?$/)
  })

  it("shows a suggestion where the agent made it, and leaves it out of the text", () => {
    const suggestion = { kind: "rule", statement: "Use npm for every script" }
    const { reply } = splitReply([
      text("Done."),
      call("t1", SUGGEST_TOOL, suggestion),
      call("t2", SUGGEST_TOOL, { kind: "wish", statement: "Be faster" }),
    ])
    expect(reply).toContainEqual({ _tag: "suggestion", toolUseId: "t1", suggestion })
    expect(reply.filter((part) => part._tag === "suggestion")).toHaveLength(1)
    expect(replyText(reply)).not.toContain("npm")
  })

  it("keeps a visual on show when the agent goes back to work after it", () => {
    const { work, reply } = splitReply([
      text("Before."),
      call("t1", humanityTool("show_chart"), chart),
      call("t2", "Bash"),
    ])
    expect(work.map((block) => block._tag)).toEqual(["text", "tool_use"])
    expect(reply.map((part) => part._tag)).toEqual(["visual"])
  })

  it("keeps every plan of the turn in the reply, in the order they came", () => {
    const { work, reply } = splitReply([
      text("Looking around."),
      call("t1", PLAN_TOOL, { title: "Pick dates", plan: "Add the picker." }),
      call("t2", "Read"),
      call("t3", PLAN_TOOL, { title: "Pick dates", plan: "Add the picker and test it." }),
    ])
    expect(work.flatMap((block) => (block._tag === "tool_use" ? [block.toolUseId] : []))).toEqual([
      "t2",
    ])
    expect(reply).toEqual([
      {
        _tag: "plan",
        toolUseId: "t1",
        plan: { title: "Pick dates", body: "Add the picker." },
      },
      {
        _tag: "plan",
        toolUseId: "t3",
        plan: { title: "Pick dates", body: "Add the picker and test it." },
      },
    ])
  })

  it("leaves the plan out of the reply's text", () => {
    const { reply } = splitReply([
      call("t1", PLAN_TOOL, { title: "Pick dates", plan: "Add the picker." }),
      call("t2", "Edit"),
      text("The reports page picks its dates now."),
    ])
    expect(reply.map((part) => part._tag)).toEqual(["plan", "text"])
    expect(replyText(reply)).toBe("The reports page picks its dates now.")
  })

  it("leaves a visual that was refused among the steps", () => {
    const { work, reply } = splitReply([
      call("t1", humanityTool("show_chart"), { title: "Broken" }),
      text("Sorry."),
    ])
    expect(work).toHaveLength(1)
    expect(reply).toEqual([{ _tag: "text", text: "Sorry." }])
  })
})
