import { assert, describe, it } from "@effect/vitest"
import { AGENT_COMMENT_LIMITS, type AgentComment, type FileDiff } from "@humanity/contracts"
import { Effect } from "effect"
import { makeReviewTools, relativeTo, type ReviewedChanges } from "../src/agent/reviewTools.ts"

const file = (filePath: string, lines: ReadonlyArray<string>, start = 10): FileDiff => ({
  filePath,
  kind: "modify",
  binary: false,
  hunks: [
    {
      index: 1,
      oldStart: start,
      oldLines: lines.filter((line) => !line.startsWith("+")).length,
      newStart: start,
      newLines: lines.filter((line) => !line.startsWith("-")).length,
      lines,
    },
  ],
})

const LOGIN = file("src/login.ts", [
  " const a = 1",
  "-const b = null",
  "+const b = read()",
  " use(b)",
])

const reviewer = (changes: ReadonlyArray<ReviewedChanges>, folder = "C:\\work\\repo") => {
  let comments: ReadonlyArray<AgentComment> = []
  const call = makeReviewTools({
    folder,
    changes: Effect.succeed(changes),
    list: Effect.sync(() => comments),
    add: (added) =>
      Effect.sync(() => {
        const made = added.map((comment, index) => ({
          ...comment,
          id: `c${comments.length + index + 1}`,
          provider: "claude-code" as const,
          createdAt: "2026-12-26T10:00:00.000Z",
        }))
        comments = [...comments, ...made]
        return made
      }),
    remove: (ids) =>
      Effect.sync(() => {
        comments = comments.filter((comment) => !ids.includes(comment.id))
      }),
  })
  return { call, left: () => comments }
}

const uncommitted = (...files: ReadonlyArray<FileDiff>): ReviewedChanges => ({
  scope: "uncommitted",
  files,
})

describe("comment_on_changes", () => {
  it.effect("puts each comment on its line, with the line's text and the changes it is in", () =>
    Effect.gen(function* () {
      const { call, left } = reviewer([
        uncommitted(LOGIN),
        { scope: "branch", files: [LOGIN, file("src/api.ts", ["+export const x = 1"], 1)] },
      ])
      const said = yield* call("comment_on_changes", {
        comments: [
          { path: "src/login.ts", line: 11, body: " `read()` can throw. " },
          {
            path: "C:\\work\\repo\\src\\login.ts",
            line: 11,
            removed: true,
            body: "Why drop this?",
          },
          { path: "./src/api.ts", line: 1, body: "Name it." },
        ],
      })
      assert.isFalse(said.isError)
      assert.include(said.text, "Left 3 comments on the changes.")
      assert.include(said.text, "[c2] src/login.ts:11 (removed line)")
      assert.deepStrictEqual(
        left().map(({ path, side, line, lineText, scope, body }) => [
          path,
          side,
          line,
          lineText,
          scope,
          body,
        ]),
        [
          ["src/login.ts", "new", 11, "const b = read()", "uncommitted", "`read()` can throw."],
          ["src/login.ts", "old", 11, "const b = null", "uncommitted", "Why drop this?"],
          ["src/api.ts", "new", 1, "export const x = 1", "branch", "Name it."],
        ],
      )
    }),
  )

  it.effect("says why a comment has no place, and still leaves the others", () =>
    Effect.gen(function* () {
      const { call, left } = reviewer([uncommitted(LOGIN)])
      const said = yield* call("comment_on_changes", {
        comments: [
          { path: "src/login.ts", line: 300, body: "Here" },
          { path: "src/other.ts", line: 1, body: "There" },
          { path: "src/login.ts", line: 10, removed: true, body: "Not removed" },
          { path: "src/login.ts", line: 12, body: "  " },
          { path: "src/login.ts", line: 12, body: "Used before it is set" },
        ],
      })
      assert.isFalse(said.isError)
      assert.include(
        said.text,
        "src/login.ts line 300 is not in the changes, which show lines 10-12",
      )
      assert.include(said.text, "src/other.ts has no changes")
      assert.include(
        said.text,
        "src/login.ts line 10 is not in the changes, which show removed lines 11",
      )
      assert.include(said.text, "src/login.ts:12 has an empty body")
      assert.strictEqual(left().length, 1)

      const none = yield* call("comment_on_changes", {
        comments: [{ path: "src/other.ts", line: 1, body: "There" }],
      })
      assert.isTrue(none.isError)
      assert.include(none.text, "No comment was left.")
    }),
  )

  it.effect("leaves a comment once, and stops at the thread's limit", () =>
    Effect.gen(function* () {
      const { call, left } = reviewer([uncommitted(LOGIN)])
      const comments = [{ path: "src/login.ts", line: 11, body: "Twice" }]
      yield* call("comment_on_changes", { comments: [...comments, ...comments] })
      const again = yield* call("comment_on_changes", { comments })
      assert.isFalse(again.isError)
      assert.include(again.text, "already on the changes")
      assert.strictEqual(left().length, 1)

      for (let round = 0; round < AGENT_COMMENT_LIMITS.perThread / 20; round++) {
        yield* call("comment_on_changes", {
          comments: Array.from({ length: 20 }, (_, index) => ({
            path: "src/login.ts",
            line: 11,
            body: `Comment ${round}-${index}`,
          })),
        })
      }
      assert.strictEqual(left().length, AGENT_COMMENT_LIMITS.perThread)
    }),
  )

  it.effect("refuses arguments that do not fit, and reports changes it cannot read", () =>
    Effect.gen(function* () {
      const { call, left } = reviewer([uncommitted(LOGIN)])
      for (const args of [
        {},
        { comments: [] },
        { comments: [{ path: "src/login.ts", line: 0, body: "x" }] },
        { comments: [{ path: "src/login.ts", line: 11, body: "x".repeat(4_001) }] },
      ]) {
        const said = yield* call("comment_on_changes", args)
        assert.isTrue(said.isError)
        assert.include(said.text, "pass 1 to 20 `comments`")
      }
      assert.strictEqual(left().length, 0)

      const broken = makeReviewTools({
        folder: "/repo",
        changes: Effect.fail("git is not installed"),
        list: Effect.succeed([]),
        add: () => Effect.succeed([]),
        remove: () => Effect.void,
      })
      const said = yield* broken("comment_on_changes", {
        comments: [{ path: "a.ts", line: 1, body: "x" }],
      })
      assert.isTrue(said.isError)
      assert.include(said.text, "git is not installed")
    }),
  )
})

describe("resolve_comments", () => {
  it.effect("takes the named comments off and lists the ones left", () =>
    Effect.gen(function* () {
      const { call, left } = reviewer([uncommitted(LOGIN)])
      yield* call("comment_on_changes", {
        comments: [
          { path: "src/login.ts", line: 11, body: "First" },
          { path: "src/login.ts", line: 12, body: `Second\n${"more ".repeat(60)}` },
        ],
      })
      const listed = yield* call("resolve_comments", {})
      assert.include(listed.text, "[c1] src/login.ts:11: First")
      assert.include(listed.text, "[c2] src/login.ts:12: Second")
      assert.notInclude(listed.text, "more")
      assert.strictEqual(left().length, 2)

      const said = yield* call("resolve_comments", { ids: ["c1", "nope"] })
      assert.include(said.text, "Resolved 1 comment.")
      assert.include(said.text, "[c2]")
      const last = yield* call("resolve_comments", { ids: ["c2"] })
      assert.include(last.text, "None of your comments is left")
    }),
  )
})

describe("relativeTo", () => {
  it("reads a path as the diff names it", () => {
    assert.strictEqual(relativeTo("/repo", "/repo/src/a.ts"), "src/a.ts")
    assert.strictEqual(relativeTo("C:\\Repo\\", "c:/repo/src\\a.ts"), "src/a.ts")
    assert.strictEqual(relativeTo("/repo", "././src/a.ts"), "src/a.ts")
    assert.strictEqual(relativeTo("/repo", "/repository/a.ts"), "/repository/a.ts")
  })
})
