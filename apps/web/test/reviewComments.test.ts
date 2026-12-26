import type { FileDiff } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { anchorOf } from "@/features/diff/HunkView"
import {
  formatReviewComments,
  type ReviewComment,
  reviewComments,
  shownIn,
  staleComments,
} from "@/features/diff/reviewComments"

const comment = (
  id: string,
  path: string,
  line: number,
  body: string,
  side: "new" | "old" = "new",
  lineText = "const user = await load(id)",
): ReviewComment => ({ id, path, side, line, lineText, body })

const file: FileDiff = {
  filePath: "src/app.ts",
  kind: "modify",
  binary: false,
  hunks: [
    {
      index: 1,
      oldStart: 10,
      oldLines: 2,
      newStart: 10,
      newLines: 2,
      lines: [" const a = 1", "-const user = load(id)", "+const user = await load(id)"],
    },
  ],
} as unknown as FileDiff

describe("review comments", () => {
  it("anchors a comment to the new line, or to the old one for a removed line", () => {
    expect(anchorOf("a.ts", { kind: "add", text: "x", newNumber: 4 })).toEqual({
      path: "a.ts",
      side: "new",
      line: 4,
      lineText: "x",
    })
    expect(anchorOf("a.ts", { kind: "remove", text: "y", oldNumber: 7 })).toEqual({
      path: "a.ts",
      side: "old",
      line: 7,
      lineText: "y",
    })
    expect(anchorOf("a.ts", { kind: "meta", text: "\\ No newline" })).toBeUndefined()
  })

  it("writes them as one message, by file and line, quoting each line", () => {
    expect(
      formatReviewComments([
        comment("2", "src/b.ts", 3, "Rename this.", "old", "let x"),
        comment("1", "src/a.ts", 42, "  Handle the not-found case.  "),
      ]),
    ).toBe(
      [
        "My review comments on the uncommitted changes (2):",
        "src/a.ts, line 42:\n> const user = await load(id)\nHandle the not-found case.",
        "src/b.ts, removed line 3:\n> let x\nRename this.",
      ].join("\n\n"),
    )
  })

  it("finds the comments whose line is no longer in the diff", () => {
    const kept = comment("kept", "src/app.ts", 11, "ok")
    const moved = comment("moved", "src/app.ts", 12, "gone")
    const changed = comment("changed", "src/app.ts", 11, "text differs", "new", "other text")
    expect([...staleComments([file], [kept, moved, changed])]).toEqual(["moved", "changed"])
  })

  it("shows a comment wherever its line number means the same line", () => {
    const uncommitted = comment("1", "src/a.ts", 4, "Rename.")
    const removed = comment("2", "src/a.ts", 4, "Keep it.", "old")
    const turn = { ...comment("3", "src/a.ts", 4, "Why?"), scope: "turn:t1" }
    const places = ["uncommitted", "branch", "turn:t1", "turn:t2"]
    expect(places.map((place) => shownIn(uncommitted, place))).toEqual([true, true, false, false])
    expect(places.map((place) => shownIn(removed, place))).toEqual([true, false, false, false])
    expect(places.map((place) => shownIn(turn, place))).toEqual([false, false, true, false])
  })

  it("says which changes the comments are on", () => {
    const heading = (...scopes: ReadonlyArray<string | undefined>) =>
      formatReviewComments(
        scopes.map((scope, index) => ({ ...comment(`${index}`, "a.ts", 1, "x"), scope })),
      ).split("\n")[0]
    expect(heading("branch")).toBe("My review comments on this branch's changes (1):")
    expect(heading("turn:t1")).toBe("My review comments on one turn's changes (1):")
    expect(heading(undefined, "branch")).toBe("My review comments on this thread's changes (2):")
  })

  it("takes another heading, and copies comments to another store with ids of their own", () => {
    const pending = [comment("1", "src/a.ts", 42, "Not here.")]
    expect(formatReviewComments(pending, "My comments on this change:").split("\n")[0]).toBe(
      "My comments on this change:",
    )
    const store = reviewComments("moved-comments")
    store.addAll(pending)
    store.clear()
  })

  it("keeps working without browser storage", () => {
    const store = reviewComments("no-storage")
    store.add({ path: "a.ts", side: "new", line: 1, lineText: "x" }, "hi")
    store.clear()
  })
})
