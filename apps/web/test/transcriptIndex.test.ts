import { PLAN_TOOL } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  filterCounts,
  searchTranscript,
  stepHit,
  transcriptEntries,
  transcriptOutline,
} from "../src/features/chat/transcriptIndex.ts"
import { reviewBlocker, verdictsFor } from "../src/features/session/panel/pullRequestReview.ts"
import { assistantText, message, toolTurn, userText } from "./screenshots/fixtures.ts"

const S = "thread-1"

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
  it("finds text, and narrows by kind", () => {
    const entries = build()
    expect(searchTranscript(entries, "AUTH", "all").map((hit) => hit.kind)).toEqual([
      "prompt",
      "edit",
      "reply",
    ])
    expect(searchTranscript(entries, "", "prompts")).toHaveLength(2)
    expect(searchTranscript(entries, "", "all")).toHaveLength(0)
    expect(filterCounts(entries, "")).toEqual({ all: 0, prompts: 2, edits: 1, errors: 2 })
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
    expect(searchTranscript(entries, "90 days", "all").map((hit) => hit.kind)).toEqual(["reply"])
    expect(searchTranscript(entries, "pick the dates", "all")).toHaveLength(1)
  })

  it("outlines each turn with its edits and errors", () => {
    expect(
      transcriptOutline(build()).map(({ turn, title, edits, errors }) => [
        turn,
        title,
        edits,
        errors,
      ]),
    ).toEqual([
      [1, "Refactor the auth middleware", 1, 1],
      [2, "Now fix the failing tests", 0, 1],
    ])
  })

  it("wraps around the hits", () => {
    expect(stepHit(3, -1, 1)).toBe(0)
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
