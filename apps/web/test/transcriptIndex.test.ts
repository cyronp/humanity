import { PLAN_TOOL } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  transcriptResults,
  findPattern,
  stepHit,
  transcriptEntries,
} from "../src/features/chat/transcriptIndex.ts"
import { reviewBlocker, verdictsFor } from "../src/features/session/panel/pullRequestReview.ts"
import { assistantText, message, toolTurn, userText } from "./screenshots/fixtures.ts"

const S = "thread-1"

const search = (entries: ReturnType<typeof transcriptEntries>, query: string) =>
  transcriptResults(entries, findPattern(query))

const build = () => {
  const edit = toolTurn(
    S,
    [
      { id: "t1", name: "Edit", input: { file_path: "src/auth.ts" } },
      { id: "t2", name: "Bash", input: { command: "npm test" }, status: "failed" },
    ],
    2,
  )
  const messages = [
    userText(S, "Refactor the auth middleware\nKeep the API", 1),
    ...edit.messages,
    assistantText(S, "Moved the token check into auth.ts.", 3),
    userText(S, "Now fix the failing tests", 4),
    message(S, { _tag: "notice", level: "error", text: "The agent stopped: rate limited" }, 5),
  ]
  const toolCalls = Object.fromEntries(edit.toolCalls.map((call) => [call.toolUseId, call]))
  return transcriptEntries(messages, toolCalls)
}

describe("transcript index", () => {
  it("finds text across prompts, tools and replies", () => {
    const entries = build()
    expect(search(entries, "AUTH").map((hit) => hit.kind)).toEqual(["prompt", "tool", "reply"])
    expect(search(entries, "")).toHaveLength(0)
    expect(search(entries, "failed")).toHaveLength(1)
    expect(search(entries, "rate limited")).toHaveLength(1)
  })

  it("counts every literal match, including partial identifiers and repeats in one message", () => {
    const entries = transcriptEntries(
      [
        userText(S, "auth Auth requireAuth auth2 _auth auth_token éauth", 1),
        assistantText(S, "AUTH (auth) auth.ts", 2),
      ],
      {},
    )
    const results = search(entries, "auth")
    expect(results).toHaveLength(10)
    expect(results[2]).toMatchObject({ start: 17, end: 21 })
    expect("requireAuth".match(findPattern("auth")!)).toEqual(["Auth"])
    expect(search(entries, "auth ")).toHaveLength(5)
    expect(search(entries, "auth.ts")).toHaveLength(1)
    expect(search(entries, "auth.*")).toHaveLength(0)
  })

  it("finds phrases across Markdown and ignores hidden link destinations", () => {
    const entries = transcriptEntries(
      [assistantText(S, "Check **the** `app.ts` [file](https://example.test).", 1)],
      {},
    )
    expect(search(entries, "the app.ts file")).toHaveLength(1)
    expect(search(entries, "example")).toHaveLength(0)
  })

  it("counts a failed edit once and distinguishes the trace from the answer", () => {
    const edit = toolTurn(
      S,
      [{ id: "failed", name: "Edit", input: { file_path: "src/file.ts" }, status: "failed" }],
      2,
    )
    const entries = transcriptEntries(
      [assistantText(S, "Before", 1), ...edit.messages, assistantText(S, "After", 3)],
      { failed: edit.toolCalls[0]! },
    )
    const hits = search(entries, "file.ts")
    expect(hits).toHaveLength(1)
    expect(search(entries, "Before")[0]?.inTrace).toBe(true)
    expect(search(entries, "After")[0]?.inTrace).toBe(false)
  })

  it("finds the words of a plan as part of the reply", () => {
    const { messages, toolCalls } = toolTurn(
      S,
      [
        {
          id: "p1",
          name: PLAN_TOOL,
          input: { title: "Pick the dates", plan: "1. Clamp the range to 90 days." },
        },
      ],
      2,
    )
    const entries = transcriptEntries(
      messages,
      Object.fromEntries(toolCalls.map((call) => [call.toolUseId, call])),
    )
    expect(search(entries, "90 days").map((hit) => hit.kind)).toEqual(["reply"])
    expect(search(entries, "pick the dates")).toHaveLength(1)
  })

  it("wraps around the hits", () => {
    expect(stepHit(3, -1, 1)).toBe(0)
    expect(stepHit(3, -1, -1)).toBe(2)
    expect(stepHit(3, 2, 1)).toBe(0)
    expect(stepHit(3, 0, -1)).toBe(2)
    expect(stepHit(0, 0, 1)).toBe(-1)
  })
})

describe("pull request review", () => {
  it("offers no request for changes on GitLab, and needs a reason for one", () => {
    expect(verdictsFor("gitlab")).not.toContain("request_changes")
    expect(reviewBlocker("request_changes", " ", 2)).toBeDefined()
    expect(reviewBlocker("approve", "", 0)).toBeUndefined()
    expect(reviewBlocker("comment", "", 0)).toBeDefined()
  })
})
