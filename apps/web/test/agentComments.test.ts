import type { AgentComment, FileDiff } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  authorsOf,
  commentsHere,
  placeAgentComments,
  unanswered,
} from "@/features/diff/agentComments"
import { formatReviewComments, type ReviewComment } from "@/features/diff/reviewComments"
import { reviewRequest } from "@/features/session/panel/reviewRequest"
import { commentsIn, leftCount, resolvedCount } from "@/features/tools/reviewComments"

const fileOf = (filePath: string, lines: ReadonlyArray<string>, newStart = 10): FileDiff =>
  ({
    filePath,
    kind: "modify",
    binary: false,
    hunks: [
      {
        index: 1,
        oldStart: 10,
        oldLines: lines.filter((line) => !line.startsWith("+")).length,
        newStart,
        newLines: lines.filter((line) => !line.startsWith("-")).length,
        lines,
      },
    ],
  }) as unknown as FileDiff

const app = fileOf("src/app.ts", [
  " const a = 1",
  "-const user = load(id)",
  "+const user = await load(id)",
])

const said = (id: string, overrides: Partial<AgentComment> = {}): AgentComment => ({
  id,
  provider: "claude-code",
  scope: "uncommitted",
  path: "src/app.ts",
  side: "new",
  line: 11,
  lineText: "const user = await load(id)",
  body: "`load` can throw.",
  createdAt: "2026-12-26T10:00:00.000Z",
  ...overrides,
})

const mine = (id: string, answers?: ReviewComment["answers"]): ReviewComment => ({
  id,
  path: "src/app.ts",
  side: "new",
  line: 11,
  lineText: "const user = await load(id)",
  body: "Fix this.",
  answers,
})

const lines = (placed: ReadonlyArray<AgentComment>) => placed.map(({ id, line }) => [id, line])

describe("the agent's comments on the diff", () => {
  it("puts each on its line, on the side it was left on", () => {
    const removed = said("old", { side: "old", line: 11, lineText: "const user = load(id)" })
    expect(lines(placeAgentComments([app], [said("new"), removed], "uncommitted"))).toEqual([
      ["new", 11],
      ["old", 11],
    ])
  })

  it("follows a line that moved, to the nearest one with the same text", () => {
    const moved = fileOf("src/app.ts", ["+return null", " x", "+return null"], 20)
    const comment = said("c", { line: 21, lineText: "return null" })
    expect(lines(placeAgentComments([moved], [comment], "uncommitted"))).toEqual([["c", 20]])
    const later = said("c", { line: 40, lineText: "return null" })
    expect(lines(placeAgentComments([moved], [later], "uncommitted"))).toEqual([["c", 22]])
  })

  it("hides one whose line changed or left the diff, and never follows an empty line", () => {
    const changed = said("changed", { lineText: "const user = await load(name)" })
    const elsewhere = said("elsewhere", { path: "src/other.ts" })
    const empty = said("empty", { line: 40, lineText: "  " })
    const blank = fileOf("src/app.ts", ["+  ", "+x"])
    expect(placeAgentComments([app], [changed, elsewhere], "uncommitted")).toEqual([])
    expect(placeAgentComments([blank], [empty], "uncommitted")).toEqual([])
  })

  it("shows comments on uncommitted lines on the branch too, but not on removed lines", () => {
    const removed = said("old", { side: "old", line: 11, lineText: "const user = load(id)" })
    expect(lines(placeAgentComments([app], [said("new"), removed], "branch"))).toEqual([
      ["new", 11],
    ])
  })

  it("only shows a comment in a turn's changes when its line is exactly there", () => {
    const comments = [said("here"), said("moved", { line: 30 })]
    expect(lines(placeAgentComments([app], comments, "turn:t1"))).toEqual([["here", 11]])
  })

  it("goes file by file and line by line, the way the diff reads", () => {
    const other = fileOf("src/b.ts", ["+one", "+two"])
    const comments = [
      said("b2", { path: "src/b.ts", line: 11, lineText: "two" }),
      said("b1", { path: "src/b.ts", line: 10, lineText: "one" }),
      said("a"),
    ]
    expect(lines(placeAgentComments([app, other], comments, "uncommitted"))).toEqual([
      ["a", 11],
      ["b1", 10],
      ["b2", 11],
    ])
  })

  it("leaves out the ones the human answered", () => {
    const placed = [said("one"), said("two")]
    const answers = [mine("m1", { id: "one", body: "`load` can throw." }), mine("m2")]
    expect(unanswered(placed, answers).map(({ id }) => id)).toEqual(["two"])
  })

  it("says who left the comments and counts them with the human's own", () => {
    const placed = [said("one"), said("two", { provider: "codex" })]
    expect(authorsOf(placed)).toBe("Claude Code and Codex")
    expect(commentsHere("src/app.ts", placed, [mine("m1")])).toEqual({
      count: 3,
      title: "2 comments from Claude Code and Codex, 1 comment of yours",
    })
    expect(commentsHere("src/b.ts", placed, [mine("m1")])).toBeUndefined()
  })

  it("quotes the agent's comment above the human's answer", () => {
    const answer = mine("m1", { id: "one", body: "`load` can throw.\n\nCatch it." })
    expect(formatReviewComments([answer])).toBe(
      [
        "My review comments on the uncommitted changes (1):",
        'src/app.ts, line 11:\n> const user = await load(id)\nYou commented: "`load` can throw. Catch it."\nFix this.',
      ].join("\n\n"),
    )
  })
})

describe("asking for a review", () => {
  it("names what the diff shows, and offers nothing for an older turn", () => {
    expect(reviewRequest("uncommitted", "t2")).toMatch(/^Review the uncommitted changes\./)
    expect(reviewRequest("branch", undefined)).toMatch(/^Review this branch's changes\./)
    expect(reviewRequest({ turn: "t2" }, "t2")).toMatch(/^Review what the last turn changed\./)
    expect(reviewRequest({ turn: "t1" }, "t2")).toBeUndefined()
  })
})

describe("the comment tools in the chat", () => {
  it("reads the comments from the call, skipping what has no place", () => {
    const comments = [
      { path: "a.ts", line: 3, body: " Rename it. " },
      { path: "a.ts", line: 4, body: "Keep it.", removed: true },
      { path: "a.ts", body: "Nowhere." },
      "nothing",
    ]
    expect(commentsIn({ comments })).toEqual([
      { path: "a.ts", line: 3, side: "new", body: "Rename it." },
      { path: "a.ts", line: 4, side: "old", body: "Keep it." },
    ])
    expect(commentsIn({ comments: "x" })).toEqual([])
    expect(commentsIn(null)).toEqual([])
  })

  it("counts what was left and resolved from the first line of the result", () => {
    expect(leftCount("Left 3 comments on the changes.\n[a] a.ts:1")).toBe(3)
    expect(leftCount("Left 1 comment on the changes.")).toBe(1)
    expect(leftCount("No comment was left.")).toBe(0)
    expect(leftCount(undefined)).toBe(0)
    expect(resolvedCount("Resolved 2 comments.")).toBe(2)
    expect(resolvedCount("None of your comments is left on the changes.")).toBe(0)
  })
})
