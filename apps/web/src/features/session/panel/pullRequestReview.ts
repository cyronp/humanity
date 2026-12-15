import type { Forge, PullRequestReview, ReviewVerdict } from "@humanity/contracts"
import type { ReviewComment } from "@/features/diff/reviewComments"

export const reviewCommentsKey = (sessionId: string, number: number) => `pr-${sessionId}-${number}`

export const toReviewPayload = (
  headSha: string,
  summary: string,
  comments: ReadonlyArray<ReviewComment>,
  verdict: ReviewVerdict = "comment",
): PullRequestReview => ({
  headSha,
  verdict,
  body: summary.trim(),
  comments: comments
    .filter((comment) => comment.body.trim() !== "")
    .map((comment) => ({
      path: comment.path,
      side: comment.side,
      line: comment.line,
      body: comment.body.trim(),
    })),
})

export const VERDICT_LABELS: Readonly<Record<ReviewVerdict, string>> = {
  comment: "Comment",
  approve: "Approve",
  request_changes: "Request changes",
}

export const verdictsFor = (forge: Forge): ReadonlyArray<ReviewVerdict> =>
  forge === "gitlab" ? ["comment", "approve"] : ["comment", "approve", "request_changes"]

export const reviewBlocker = (
  verdict: ReviewVerdict,
  summary: string,
  comments: number,
): string | undefined => {
  if (verdict === "request_changes" && summary.trim() === "") {
    return "Say what should change before requesting changes."
  }
  if (verdict === "comment" && comments === 0 && summary.trim() === "") {
    return "Add a line comment or a summary to post."
  }
  return undefined
}
