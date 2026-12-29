import {
  type ActivityMap,
  type BreakReport,
  type ImportCandidate,
  type Investigation,
  type ReplayPage,
  type ReplayRevision,
  type Session,
  SessionId,
  TerminalId,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { groupActivity, overlapBranches } from "../src/features/activity/activity.ts"
import { runServers, sameServer } from "../src/features/compare/previews.ts"
import { matchesCandidate, resumeLabel } from "../src/features/imports/imports.ts"
import {
  breakSummary,
  joinPages,
  outcomeName,
  revisionName,
} from "../src/features/replay/replay.ts"

const revision = (id: string, more: Partial<ReplayRevision> = {}): ReplayRevision => ({
  id,
  kind: "after_turn",
  messageId: id,
  at: "2026-01-01T12:00:00.000Z",
  label: id,
  forkMessageId: null,
  latest: false,
  available: true,
  unavailableReason: null,
  checks: [],
  ...more,
})

const investigation = (more: Partial<Investigation>): Investigation => ({
  id: "i",
  sessionId: SessionId.make("s"),
  suite: "test",
  command: "npm test",
  state: "completed",
  probes: [],
  lastPass: null,
  firstFail: null,
  conclusive: false,
  note: null,
  startedAt: "2026-01-01T12:00:00.000Z",
  endedAt: null,
  ...more,
})

describe("what broke a check", () => {
  const revisions = [revision("good"), revision("bad")]
  const report = (more: Partial<BreakReport>): BreakReport => ({
    suite: "test",
    interval: { _tag: "NoFailure" },
    approved: true,
    investigation: null,
    ...more,
  })
  const interval = {
    _tag: "Interval",
    lastPass: "good",
    firstFail: "bad",
    between: ["x", "y"],
    inconsistent: false,
  } as const

  it("does not blame an edit when nothing passed before", () => {
    const text = breakSummary(report({ interval: { _tag: "NoPass", firstFail: "bad" } }), revisions)
    expect(text).toContain("never passed")
  })

  it("says how many states are untested, and when the result is not steady", () => {
    expect(breakSummary(report({ interval }), revisions)).toContain("2 kept states lie")
    const flaky = report({ interval: { ...interval, inconsistent: true } })
    expect(breakSummary(flaky, revisions)).toContain("may not be the cause")
  })

  it("is only sure once both ends were run again with nothing between", () => {
    const found = { lastPass: "good", firstFail: "bad" }
    const sure = report({ interval, investigation: investigation({ ...found, conclusive: true }) })
    const unsure = report({ interval, investigation: investigation(found) })
    expect(breakSummary(sure, revisions)).toContain("Both were run again")
    expect(breakSummary(unsure, revisions)).toContain("somewhere between")
  })

  it("names states and outcomes", () => {
    expect(revisionName(revision("a", { label: "x".repeat(80) })).length).toBeLessThan(70)
    expect(revisionName(revision("a", { latest: true }))).toBe("Now: a")
    expect(outcomeName("timeout")).toBe("timed out")
    expect(outcomeName(null)).toBe("could not run")
  })
})

describe("runServers", () => {
  it("finds the server each run started, and none for the others", () => {
    const server = (terminalId: string | null, port: number) => ({
      terminalId: terminalId === null ? null : TerminalId.make(terminalId),
      url: `http://localhost:${port}/`,
    })
    expect(
      runServers([server(null, 3000), server("t2", 3001)], { a: ["t1"], b: ["t2", "t3"] }),
    ).toEqual({ a: undefined, b: "http://localhost:3001/" })
  })
})

describe("sameServer", () => {
  it("sees one server under two names", () => {
    expect(sameServer(["http://localhost:3000/a", "http://127.0.0.1:3000/b"])).toBe(true)
    expect(sameServer(["http://localhost:3000/", "http://localhost:3001/", undefined])).toBe(false)
    expect(sameServer([undefined, undefined])).toBe(false)
  })
})

describe("activity", () => {
  const [a, b, c] = ["a", "b", "c"].map((id) => SessionId.make(id)) as [
    SessionId,
    SessionId,
    SessionId,
  ]
  const map: ActivityMap = {
    threads: [
      { sessionId: a, worktree: "/one", inWorktree: true, activity: null },
      { sessionId: b, worktree: "/one", inWorktree: true, activity: null },
      { sessionId: c, worktree: "/two", inWorktree: true, activity: null },
    ],
    files: [
      { path: "x.ts", editing: [a], edited: [c], shared: [], overlap: true },
      { path: "y.ts", editing: [], edited: [], shared: [a, b], overlap: false },
    ],
    cut: false,
  }

  it("groups the files by thread and by worktree", () => {
    const paths = (view: "threads" | "worktrees") =>
      groupActivity(map, view).map((group) => [group.key, group.files.map((file) => file.path)])
    expect(paths("threads")).toEqual([
      ["a", ["x.ts", "y.ts"]],
      ["b", ["y.ts"]],
      ["c", ["x.ts"]],
    ])
    expect(paths("worktrees")).toEqual([
      ["/one", ["x.ts", "y.ts"]],
      ["/two", ["x.ts"]],
    ])
  })

  it("offers the branches that changed the same files", () => {
    const sessions = [
      { id: a, inWorktree: true, branch: "one" },
      { id: b, inWorktree: true, branch: "one" },
      { id: c, inWorktree: false, branch: "main" },
    ] as unknown as ReadonlyArray<Session>
    expect(overlapBranches(map.files, sessions)).toEqual(["one"])
  })
})

describe("imports", () => {
  const candidate = {
    title: "Fix the date picker",
    accountName: "Work",
    provider: "codex",
    imported: null,
    resume: "native",
  } as unknown as ImportCandidate

  it("finds one by its title, account and provider", () => {
    expect(matchesCandidate(candidate, "picker work codex")).toBe(true)
    expect(matchesCandidate(candidate, "picker personal")).toBe(false)
  })

  it("says what will happen to it", () => {
    expect(resumeLabel(candidate)).toBe("Can go on")
    expect(resumeLabel({ ...candidate, resume: "handoff" })).toBe("As a record")
    expect(resumeLabel({ ...candidate, imported: SessionId.make("s") })).toBe("Open the thread")
  })
})

describe("the timeline while the agent works", () => {
  const page = (ids: ReadonlyArray<string>, before: string | null): ReplayPage => ({
    entries: ids.map((id) => ({
      id,
      kind: "turn",
      at: "2026-01-01T12:00:00.000Z",
      title: id,
      detail: null,
      tone: "neutral",
      messageId: null,
      revisionId: null,
      terminalId: null,
      captureId: null,
    })),
    before,
    total: 9,
    restorable: 0,
  })
  const ids = (joined: ReplayPage) => joined.entries.map((entry) => entry.id).join("")

  it("keeps the earlier entries that were read", () => {
    const joined = joinPages(page(["a", "b", "c"], "a"), page(["b", "c", "d"], "b"))
    expect(ids(joined)).toBe("abcd")
    expect(joined.before).toBe("a")
  })

  it("starts from the newest page when the two do not meet", () => {
    expect(ids(joinPages(page(["a"], null), page(["x", "y"], "x")))).toBe("xy")
    expect(ids(joinPages(undefined, page(["x"], null)))).toBe("x")
  })
})
