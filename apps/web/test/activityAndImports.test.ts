import {
  type ActivityMap,
  type ImportCandidate,
  type Session,
  SessionId,
  TerminalId,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { groupActivity, overlapBranches } from "../src/features/activity/activity.ts"
import { onServer, pathOf, runServers, sameServer } from "../src/features/compare/previews.ts"
import { matchesCandidate, resumeLabel } from "../src/features/imports/imports.ts"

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

describe("synced pages", () => {
  it("keeps the page and changes the server", () => {
    const path = pathOf("http://localhost:3000/reports?days=7#top")
    expect(path).toBe("/reports?days=7#top")
    expect(onServer("http://localhost:4000/old", path)).toBe(
      "http://localhost:4000/reports?days=7#top",
    )
    expect(pathOf("nonsense")).toBe("/")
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
