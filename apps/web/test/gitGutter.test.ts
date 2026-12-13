import { UNCOMMITTED_SHA } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { blameAge, blameInitial, blameLabel, lineChanges } from "@/features/files/gitGutter"

describe("lineChanges", () => {
  it("marks added, modified and deleted lines against HEAD", () => {
    const head = "one\ntwo\nthree\nfour\n"
    const current = "one\nTWO\nthree\nextra\n"
    expect([...lineChanges(head, current)]).toEqual([
      [2, "modified"],
      [4, "modified"],
    ])
    expect([...lineChanges("a\nb\n", "a\nnew\nb\n")]).toEqual([[2, "added"]])
    expect([...lineChanges("a\nb\nc\n", "a\nc\n")]).toEqual([[1, "deleted"]])
  })

  it("ignores line endings", () => {
    expect(lineChanges("a\nb\n", "a\r\nb\r\n").size).toBe(0)
  })
})

describe("blame labels", () => {
  const now = Date.UTC(2026, 0, 31)
  it("says how long ago a line changed", () => {
    expect(blameAge(now / 1000 - 30, now)).toBe("just now")
    expect(blameAge(now / 1000 - 3 * 3600, now)).toBe("3h ago")
    expect(blameAge(now / 1000 - 40 * 86_400, now)).toBe("1mo ago")
  })

  it("names uncommitted lines", () => {
    const range = {
      startLine: 1,
      lines: 1,
      author: "Ada",
      authorEmail: "ada@example.com",
      avatarUrl: null,
      time: now / 1000,
      summary: "x",
    }
    expect(blameLabel({ ...range, sha: UNCOMMITTED_SHA }, now)).toBe("Not committed yet")
    expect(blameLabel({ ...range, sha: "a".repeat(40) }, now)).toBe("Ada · just now")
  })

  it("falls back to the author's initial", () => {
    expect(blameInitial("  ada lovelace")).toBe("A")
    expect(blameInitial("")).toBe("?")
  })
})
