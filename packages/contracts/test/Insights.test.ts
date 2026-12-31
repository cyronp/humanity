import { describe, expect, it } from "vitest"
import {
  activityMap,
  type BriefingEntry,
  briefingEntries,
  editedPathsOf,
  forecastUsage,
  limitHandoffMessage,
  limitResetsAt,
  type LimitSample,
  matchesBookmark,
  ProjectId,
  quotaExhausted,
  SessionId,
  stuckRunOf,
  templateBlanks,
  templateDraft,
  templateVariables,
  type ThreadWork,
  type ToolCall,
} from "../src/index.ts"

const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 0, minutes)).toISOString()

describe("briefingEntries", () => {
  const entry = (id: string, more: Partial<BriefingEntry>): BriefingEntry => ({
    id,
    kind: "completed",
    sessionId: SessionId.make("s1"),
    projectId: ProjectId.make("p1"),
    threadTitle: "Thread",
    text: "",
    messageId: null,
    at: at(0),
    unresolved: false,
    ...more,
  })

  it("puts read events away and keeps unanswered requests", () => {
    const entries = [
      entry("done", { at: at(1) }),
      entry("ask", { kind: "waiting", at: at(1), unresolved: true }),
      entry("later", { sessionId: SessionId.make("s2"), at: at(9) }),
    ]
    expect(briefingEntries(entries, at(5)).map((each) => each.id)).toEqual(["ask", "later"])
  })

  it("keeps the latest turn of a thread only", () => {
    const entries = [entry("a", { kind: "failed", at: at(1) }), entry("b", { at: at(2) })]
    expect(briefingEntries(entries, null).map((each) => each.id)).toEqual(["b"])
  })
})

describe("activityMap", () => {
  const work = (id: string, more: Partial<ThreadWork>): ThreadWork => ({
    sessionId: SessionId.make(id),
    worktree: `/w/${id}`,
    inWorktree: true,
    activity: null,
    editing: [],
    changed: [],
    touched: [],
    ...more,
  })

  it("shows two worktrees that edit one file as an overlap", () => {
    const map = activityMap([
      work("a", { changed: ["x.ts", "a.ts"] }),
      work("b", { editing: ["x.ts"] }),
    ])
    expect(map.files.map((file) => [file.path, file.overlap])).toEqual([
      ["x.ts", true],
      ["a.ts", false],
    ])
  })

  it("leaves shared changes unattributed unless one thread is known to have made them", () => {
    const shared = { worktree: "/repo", inWorktree: false, changed: ["mine.ts", "whose.ts"] }
    const map = activityMap([work("a", { ...shared, touched: ["mine.ts"] }), work("b", shared)])
    const file = (path: string) => map.files.find((each) => each.path === path)
    expect(file("mine.ts")).toMatchObject({ edited: ["a"], shared: [], overlap: false })
    expect(file("whose.ts")).toMatchObject({ edited: [], shared: ["a", "b"], overlap: false })
  })

  it("does not count a read as an edit", () => {
    expect(editedPathsOf("Read", { file_path: "x.ts" })).toEqual([])
    expect(editedPathsOf("Edit", { file_path: "x.ts" })).toEqual(["x.ts"])
    expect(editedPathsOf("ApplyPatch", { changes: [{ path: "y.ts" }] })).toEqual(["y.ts"])
  })
})

describe("forecastUsage", () => {
  const sample = (minutes: number, utilization: number, more: Partial<LimitSample> = {}) => ({
    provider: "claude-code" as const,
    accountKey: "a",
    window: "five_hour" as const,
    utilization,
    resetsAt: at(300),
    sampledAt: at(minutes),
    ...more,
  })

  it("estimates when sustained use reaches the limit", () => {
    const [forecast] = forecastUsage(
      [0, 20, 40, 60].map((minutes) => sample(minutes, minutes)),
      new Date(at(60)),
    )
    expect(forecast).toMatchObject({ state: "before_reset", expectedAt: at(100), samples: 4 })
  })

  it("widens the range after a spike", () => {
    const [forecast] = forecastUsage(
      [
        sample(0, 10),
        sample(18, 11),
        sample(22, 11),
        sample(38, 40),
        sample(42, 40),
        sample(60, 41),
      ],
      new Date(at(60)),
    )
    expect(Date.parse(forecast!.earliestAt!)).toBeLessThan(Date.parse(forecast!.expectedAt!))
  })

  it("forgets everything before a reset", () => {
    const [forecast] = forecastUsage(
      [sample(0, 80), sample(30, 90), sample(60, 95), sample(70, 2, { resetsAt: at(600) })],
      new Date(at(71)),
    )
    expect(forecast).toMatchObject({ state: "unknown", samples: 1, expectedAt: null })
  })

  it("does not guess from old or missing readings", () => {
    const old = [sample(0, 10), sample(20, 20), sample(40, 30)]
    expect(forecastUsage(old, new Date(at(200)))[0]?.state).toBe("unknown")
    expect(forecastUsage(old, new Date(at(301)))[0]?.state).toBe("unknown")
    expect(forecastUsage([], new Date(at(0)))).toEqual([])
  })

  it("keeps accounts and windows apart", () => {
    const all = [
      sample(0, 1),
      sample(0, 1, { accountKey: "b" }),
      sample(0, 1, { window: "seven_day" }),
    ]
    expect(forecastUsage(all, new Date(at(1)))).toHaveLength(3)
  })
})

describe("stuckRunOf", () => {
  let id = 0
  const call = (command: string, output: string, failed = true): ToolCall => ({
    id: `${++id}`,
    sessionId: SessionId.make("s"),
    toolUseId: `t${id}`,
    toolName: "Bash",
    input: { command },
    output: { toolUseId: `t${id}`, content: output, isError: failed },
    status: failed ? "failed" : "succeeded",
    startedAt: at(id),
    finishedAt: at(id),
  })
  const failing = (time: number) => call("npm test", `Error: no such table\nDone in ${time}ms`)

  it("warns after three equal failures, whatever the timing says", () => {
    expect(stuckRunOf([failing(1), failing(2)])).toBeUndefined()
    const run = stuckRunOf([failing(1), failing(2), call("ls", "ok", false), failing(3)])
    expect(run).toMatchObject({ command: "npm test", count: 3, failure: "Error: no such table" })
  })

  it("keeps one warning for one streak", () => {
    const calls = [failing(1), failing(2), failing(3)]
    expect(stuckRunOf([...calls, failing(4)])?.key).toBe(stuckRunOf(calls)?.key)
  })

  it("starts over when the failure changes or the command passes", () => {
    expect(
      stuckRunOf([failing(1), failing(2), call("npm test", "Error: other"), failing(3)]),
    ).toBeUndefined()
    expect(
      stuckRunOf([failing(1), failing(2), call("npm test", "ok", false), failing(3)]),
    ).toBeUndefined()
  })

  it("stays quiet on polling and watch loops", () => {
    const poll = () => call("curl -f http://localhost:3000/health", "Error: refused")
    expect(stuckRunOf([poll(), poll(), poll()])).toBeUndefined()
    const watch = () => call("vitest --watch", "Error: x")
    expect(stuckRunOf([watch(), watch(), watch()])).toBeUndefined()
    const fine = () => call("git status", "clean", false)
    expect(stuckRunOf([fine(), fine(), fine(), fine()])).toBeUndefined()
  })
})

describe("templates", () => {
  const template = { text: "Fix {{ issue }} in {{area}}", files: ["docs/a.md"] }

  it("has its blanks named and placed", () => {
    expect(templateVariables(template.text)).toEqual(["issue", "area"])
    expect(templateBlanks(template.text)[1]).toEqual({ name: "area", start: 19, end: 27 })
  })

  it("mentions its files once", () => {
    expect(templateDraft(template)).toBe("Fix {{ issue }} in {{area}}\n\n@docs/a.md")
    expect(templateDraft({ ...template, text: "Read @docs/a.md" })).toBe("Read @docs/a.md")
  })
})

describe("matchesBookmark", () => {
  it("looks for every word in the title and the note", () => {
    const bookmark = { title: "Database choice", note: "why SQLite" }
    expect(matchesBookmark(bookmark, "sqlite database")).toBe(true)
    expect(matchesBookmark(bookmark, "postgres")).toBe(false)
  })
})

describe("quotaExhausted", () => {
  const now = new Date(at(0))
  const full = {
    fiveHour: { utilization: 100, resetsAt: at(60) },
    sevenDay: null,
    models: [],
  }

  it("needs the provider to say so", () => {
    expect(quotaExhausted("You've hit your usage limit", null, now)).toBe(true)
    expect(quotaExhausted("429 rate limit", full, now)).toBe(true)
    expect(quotaExhausted("429 too many requests", null, now)).toBe(false)
    expect(quotaExhausted("fetch failed: ECONNRESET", full, now)).toBe(false)
    expect(quotaExhausted(null, full, now)).toBe(false)
  })

  it("resets when the last full window does, a model's only when no other is full", () => {
    const models = [{ name: "Fable", utilization: 100, resetsAt: at(300) }]
    expect(limitResetsAt({ ...full, models }, now)).toBe(at(60))
    const both = { ...full, sevenDay: { utilization: 100, resetsAt: at(200) } }
    expect(limitResetsAt(both, now)).toBe(at(200))
    expect(limitResetsAt({ ...full, fiveHour: null, models }, now)).toBe(at(300))
    expect(limitResetsAt(full, new Date(at(61)))).toBeNull()
    expect(limitResetsAt(null, now)).toBeNull()
  })

  it("lists the work left in the message", () => {
    const text = limitHandoffMessage({
      tasks: ["Write tests"],
      files: ["a.ts"],
      checks: [],
      waiting: ["go on"],
    })
    expect(text).toContain("- Write tests")
    expect(text).not.toContain("Checks to run")
    expect(text.endsWith("go on")).toBe(true)
  })
})
