import { describe, expect, it } from "vitest"
import type { FileDiff } from "@humanity/contracts"
import { computeHunks } from "@humanity/diff"
import { diffSignature, isViewed, parseViewed } from "../src/features/diff/viewedFiles.ts"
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
    expect(isViewed(viewed, "modify:src/a.ts", first)).toBe(true)
    expect(isViewed(viewed, "modify:src/a.ts", file("const a = 3\nconst b = 1\n"))).toBe(false)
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
