import { describe, expect, it } from "vitest"
import { computeHunks } from "../src/hunks.ts"
import { toDiffLines } from "../src/lines.ts"
import { linePartners, revertHunk, splitRows, wordSegments } from "../src/review.ts"

describe("word-level highlights", () => {
  it("marks the words that changed on each side", () => {
    const { old, new: next } = wordSegments("const total = 1", "const sum = 1")
    expect(old.filter((part) => part.changed).map((part) => part.text)).toEqual(["total"])
    expect(next.filter((part) => part.changed).map((part) => part.text)).toEqual(["sum"])
    expect(next.map((part) => part.text).join("")).toBe("const sum = 1")
  })
})

describe("side by side rows", () => {
  it("pairs removed lines with the added lines that follow them", () => {
    const [hunk] = computeHunks("a\nb\nc\nd\n", "a\nB\nC\nX\nd\n")
    if (hunk === undefined) throw new Error("a hunk was expected")
    const rows = toDiffLines(hunk)
    const split = splitRows(rows)
    const kinds = split.map(({ left, right }) => [
      left === undefined ? "-" : rows[left]?.kind,
      right === undefined ? "-" : rows[right]?.kind,
    ])
    expect(kinds).toEqual([
      ["context", "context"],
      ["remove", "add"],
      ["remove", "add"],
      ["-", "add"],
      ["context", "context"],
    ])
    expect(linePartners(rows).size).toBe(4)
  })
})

describe("reverting one hunk", () => {
  const before = Array.from({ length: 30 }, (_, line) => `line ${line + 1}`).join("\n") + "\n"
  const after = before.replace("line 3\n", "line three\n").replace("line 25\n", "")

  it("puts back only the hunk asked for", () => {
    const hunks = computeHunks(before, after)
    expect(hunks).toHaveLength(2)
    const [first, second] = hunks
    if (first === undefined || second === undefined) throw new Error("two hunks were expected")
    const firstBack = revertHunk(after, first)
    expect(firstBack).toBe(before.replace("line 25\n", ""))
    expect(revertHunk(after, second)).toBe(before.replace("line 3\n", "line three\n"))
  })

  it("keeps CRLF line endings", () => {
    const crlfBefore = before.replaceAll("\n", "\r\n")
    const crlfAfter = after.replaceAll("\n", "\r\n")
    const [first] = computeHunks(before, after)
    if (first === undefined) throw new Error("a hunk was expected")
    expect(revertHunk(crlfAfter, first)).toBe(crlfBefore.replace("line 25\r\n", ""))
  })

  it("refuses a file that no longer matches the hunk", () => {
    const [first] = computeHunks(before, after)
    if (first === undefined) throw new Error("a hunk was expected")
    expect(revertHunk("something else\n", first)).toBeUndefined()
  })
})
