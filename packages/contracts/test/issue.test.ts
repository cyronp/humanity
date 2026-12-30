import { describe, expect, it } from "vitest"
import { checkLogMessage, issueMessage, tailOfLog } from "../src/domain/Issue.ts"
import { type PullRequestComment, reviewCommentsMessage } from "../src/domain/PullRequest.ts"

const ESC = String.fromCharCode(27)

describe("tailOfLog", () => {
  it("drops colors, timestamps, carriage-return redraws and trailing blank lines", () => {
    const text = [
      `2026-11-30T10:00:00.1234567Z ${ESC}[31mFAIL${ESC}[0m src/a.test.ts`,
      "progress 10%\rprogress 100%",
      `${ESC}[0Ksection_start:1700000000:build\r${ESC}[0KBuilding`,
      "",
      "",
    ].join("\n")
    expect(tailOfLog(text)).toEqual({
      lines: ["FAIL src/a.test.ts", "progress 100%", "Building"],
      omitted: 0,
    })
  })

  it("keeps only the last lines, counting the ones left out", () => {
    const text = Array.from({ length: 10 }, (_, index) => `line ${index + 1}`).join("\n")
    expect(tailOfLog(text, 3)).toEqual({ lines: ["line 8", "line 9", "line 10"], omitted: 7 })
  })
})

describe("checkLogMessage", () => {
  it("fences the log so its own backticks cannot close the block", () => {
    const message = checkLogMessage({
      name: "test",
      url: "https://ci/1",
      lines: ["```", "boom"],
      omitted: 4,
    })
    expect(message).toContain('The check "test" failed (https://ci/1)')
    expect(message).toContain("without the 4 lines before")
    expect(message).toContain("````\n```\nboom\n````")
  })
})

describe("issueMessage", () => {
  it("puts the issue, its link, its description and its comments in a message", () => {
    const message = issueMessage({
      issue: {
        forge: "github",
        number: 7,
        title: "Crash on save",
        url: "https://github.com/acme/w/issues/7",
        state: "open",
        author: "ana",
        labels: [],
        commentCount: 1,
        updatedAt: "2026-11-20T00:00:00Z",
      },
      body: "It crashes.",
      comments: [{ author: "bo", body: "Same.", createdAt: "2026-11-21T09:00:00Z" }],
    })
    expect(message).toBe(
      [
        "Issue #7: Crash on save",
        "https://github.com/acme/w/issues/7",
        "It crashes.",
        "Comment by bo (2026-11-21):\nSame.",
      ].join("\n\n"),
    )
  })
})

describe("reviewCommentsMessage", () => {
  const comment = (overrides: Partial<PullRequestComment>): PullRequestComment => ({
    id: "c",
    kind: "comment",
    author: "ana",
    avatarUrl: null,
    body: "Looks good.",
    createdAt: "2026-11-21T00:00:00Z",
    url: null,
    path: null,
    line: null,
    reviewState: null,
    ...overrides,
  })
  const pullRequest = {
    forge: "github" as const,
    number: 12,
    url: "https://github.com/a/b/pull/12",
  }

  it("numbers and quotes each comment with where it sits and the review's verdict", () => {
    expect(
      reviewCommentsMessage(pullRequest, [
        comment({
          kind: "inline",
          path: "src/a.ts",
          line: 4,
          body: "Rename this.\n\nIt is unclear.",
        }),
        comment({ kind: "review", reviewState: "CHANGES_REQUESTED", author: "bo", body: "Tests?" }),
        comment({ body: "  " }),
      ]),
    ).toBe(
      [
        "Comments on the pull request #12 (https://github.com/a/b/pull/12) to address:",
        "1. ana on src/a.ts:4:\n> Rename this.\n>\n> It is unclear.",
        "2. bo (changes requested):\n> Tests?",
      ].join("\n\n"),
    )
  })

  it("speaks of one comment on a merge request without a number", () => {
    expect(reviewCommentsMessage({ ...pullRequest, forge: "gitlab" }, [comment({})])).toBe(
      "A comment on the merge request !12 (https://github.com/a/b/pull/12) to address:\n\nana:\n> Looks good.",
    )
  })
})
