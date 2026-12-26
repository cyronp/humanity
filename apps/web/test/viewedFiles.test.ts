import { describe, expect, it } from "vitest"
import type { FileDiff } from "@humanity/contracts"
import { computeHunks } from "@humanity/diff"
import {
  diffSignature,
  markViewed,
  nextUnviewed,
  parseViewed,
  viewStateOf,
} from "../src/features/diff/viewedFiles.ts"
import { filledPixels } from "../src/features/session/panel/ReviewProgress.tsx"
import { wordMarks } from "../src/features/diff/wordMarks.ts"
import { toDiffLines } from "@humanity/diff"
import { markPieces } from "../src/components/CodeLine.tsx"

const file = (proposed: string): FileDiff => ({
  filePath: "src/a.ts",
  kind: "modify",
  binary: false,
  hunks: computeHunks("const a = 1\n", proposed),
})

describe("viewed files", () => {
  it("stays viewed until the file's changes change", () => {
    const first = file("const a = 2\n")
    const viewed = { "modify:src/a.ts": diffSignature(first) }
    const again = file("const a = 3\nconst b = 1\n")
    expect(viewStateOf({}, "modify:src/a.ts", first)).toBe("unviewed")
    expect(viewStateOf(viewed, "modify:src/a.ts", first)).toBe("viewed")
    expect(viewStateOf(viewed, "modify:src/a.ts", again)).toBe("changed")
    expect(viewStateOf(viewed, "modify:src/a.ts", file("const a = 9\n"))).toBe("changed")
  })

  it("keeps a file viewed after it is committed, and tells scopes apart when it differs", () => {
    const key = "modify:src/a.ts"
    const first = file("const a = 2\n")
    const again = file("const a = 3\nconst b = 1\n")
    const viewed = markViewed({}, key, first, "uncommitted", true)
    expect(viewed).toEqual({ [key]: diffSignature(first) })
    expect(viewStateOf(viewed, key, first, "branch")).toBe("viewed")
    expect(viewStateOf(viewed, key, again, "branch")).toBe("unviewed")
    expect(viewStateOf(viewed, key, again, { turn: "t1" })).toBe("unviewed")
    expect(markViewed(viewed, key, first, "branch", false)).toEqual({})
    const both = markViewed(viewed, key, again, "branch", true)
    expect(viewStateOf(both, key, first)).toBe("viewed")
    expect(viewStateOf(markViewed(both, key, again, "branch", false), key, first)).toBe("viewed")
    expect(viewStateOf(both, key, file("const a = 4\nconst c = 9\n"), "branch")).toBe("changed")
  })

  it("moves on to the next file left, starting over at the top", () => {
    expect(nextUnviewed(["unviewed", "viewed", "changed"], 0)).toBe(2)
    expect(nextUnviewed(["unviewed", "viewed", "unviewed"], 2)).toBe(0)
    expect(nextUnviewed(["viewed", "unviewed", "viewed"], 1)).toBeUndefined()
    expect(nextUnviewed(["unviewed"], 0)).toBeUndefined()
  })

  it("fills one pixel per file, and the last one only at the end", () => {
    expect([0, 3, 7].map((viewed) => filledPixels(viewed, 7, 7))).toEqual([0, 3, 7])
    expect([1, 20, 39, 40].map((viewed) => filledPixels(viewed, 40, 12))).toEqual([1, 6, 11, 12])
  })

  it("reads only what it wrote", () => {
    expect(parseViewed('{"a":"x","b":2}')).toEqual({ a: "x" })
    expect(parseViewed("[1]")).toEqual({})
    expect(parseViewed("{bad")).toEqual({})
  })
})

describe("word marks", () => {
  it("marks the changed words of paired lines, not of rewritten ones", () => {
    const [hunk] = computeHunks(
      "const total = price * count\nold line entirely\n",
      "const total = price * amount\nsomething new here\n",
    )
    if (hunk === undefined) throw new Error("a hunk was expected")
    const rows = toDiffLines(hunk)
    const marks = wordMarks(rows)
    const removed = rows.findIndex((row) => row.text.endsWith("count"))
    expect(marks.get(removed)).toEqual([{ start: 22, end: 27 }])
    const rewritten = rows.findIndex((row) => row.text === "old line entirely")
    expect(marks.has(rewritten)).toBe(false)
  })

  it("splits tokens at the marks", () => {
    expect(
      markPieces([{ content: "const total" }, { content: " = 1" }], [{ start: 6, end: 11 }]).map(
        (piece) => [piece.text, piece.marked],
      ),
    ).toEqual([
      ["const ", false],
      ["total", true],
      [" = 1", false],
    ])
  })
})
