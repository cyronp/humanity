import { goalGoesOn, type Session } from "./Session.ts"
import type { ThreadTelemetry } from "./Telemetry.ts"

export type AttentionLevel = "needs-you" | "review" | "working" | "recent"

type Thread = Pick<Session, "status" | "goal"> & { readonly archivedAt?: string | null | undefined }
type Facts =
  Pick<ThreadTelemetry, "backgroundAgents" | "toReview" | "pullRequest" | "stopped"> | undefined

const isSettled = (thread: Thread) =>
  (thread.status === "idle" || thread.status === "interrupted") && thread.archivedAt == null

const openPullRequest = (facts: Facts) => {
  const pullRequest = facts?.pullRequest
  if (pullRequest == null || !pullRequest.own) return undefined
  return pullRequest.state === "open" || pullRequest.state === "draft" ? pullRequest : undefined
}

const worksInBackground = (facts: Facts) => (facts?.backgroundAgents ?? 0) > 0

const isLeft = (facts: Facts) => {
  if (openPullRequest(facts)?.mergesWhenReady === true) return (facts?.toReview?.files ?? 0) > 0
  return facts?.toReview != null || openPullRequest(facts) !== undefined
}

export const goesOnByItself = (facts: Pick<ThreadTelemetry, "stopped"> | undefined): boolean =>
  facts?.stopped?._tag === "limit" && facts.stopped.goesOnAt !== null

export const checksFailed = (thread: Thread, facts: Facts): boolean =>
  isSettled(thread) && !worksInBackground(facts) && openPullRequest(facts)?.ci === "failing"

export const attentionLevel = (thread: Thread, facts: Facts): AttentionLevel => {
  if (thread.status === "waiting_for_human") return "needs-you"
  if (thread.status === "error") return goesOnByItself(facts) ? "recent" : "needs-you"
  if (thread.status === "running" || goalGoesOn(thread.goal)) return "working"
  if (!isSettled(thread)) return "recent"
  if (worksInBackground(facts)) return "working"
  if (checksFailed(thread, facts)) return "needs-you"
  return thread.status === "idle" && isLeft(facts) ? "review" : "recent"
}
