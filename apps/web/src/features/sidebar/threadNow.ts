import {
  type Approval,
  attentionLevel,
  checksFailed,
  type CiState,
  plural,
  type Session,
  type ThreadTelemetry,
} from "@humanity/contracts"
import { requestLine, type RequestKind } from "@/features/review/inboxTriage"

export type NowKind =
  RequestKind | "working" | "error" | "checks" | "review" | "input" | "merging" | "later"

export interface ThreadNow {
  readonly kind: NowKind
  readonly word: string
  readonly detail: string
  readonly more: number
}

const CHECKS: Readonly<Record<CiState, string>> = {
  passing: "checks passing",
  failing: "checks failing",
  pending: "checks running",
}

const now = (kind: NowKind, word: string, detail: string, more = 0): ThreadNow => ({
  kind,
  word,
  detail,
  more,
})

const leftToReview = ({ toReview, pullRequest }: ThreadTelemetry): ThreadNow => {
  if (toReview !== null && toReview.files > 0) {
    const { files, additions, deletions } = toReview
    return now("review", plural(files, "file"), `+${additions} −${deletions}`)
  }
  if (
    pullRequest?.own === true &&
    (pullRequest.state === "open" || pullRequest.state === "draft")
  ) {
    const { ci, number, state } = pullRequest
    const known = [...(state === "draft" ? ["draft"] : []), ...(ci === null ? [] : [CHECKS[ci]])]
    return now("review", `#${number}`, known.join(", ") || "open")
  }
  return now("review", plural(toReview?.commits ?? 0, "commit"), "not merged")
}

export const threadNow = (
  session: Session,
  telemetry: ThreadTelemetry | undefined,
  requests: ReadonlyArray<Approval>,
): ThreadNow | undefined => {
  if (session.status === "waiting_for_human") {
    const [first] = requests
    if (first === undefined) return now("input", "Input", "Waiting for you")
    const { kind, word, detail } = requestLine(first)
    return now(kind, word, detail, requests.length - 1)
  }
  if (session.status === "error") return now("error", "Error", "Stopped before it finished")
  if (session.status === "running") {
    const [, word = "Working", detail = ""] = /^(\S+) (.+)$/.exec(telemetry?.activity ?? "") ?? []
    return now("working", word, detail)
  }
  if (session.goal === "waiting") return now("working", "Goal", "waiting for its agents")
  if (session.startsAfter !== undefined) return now("later", "Not started", "waits for a thread")
  const level = attentionLevel(session, telemetry)
  if (telemetry === undefined) return undefined
  if (level === "recent") {
    return telemetry.pullRequest?.own === true && telemetry.pullRequest.mergesWhenReady
      ? now("merging", `#${telemetry.pullRequest.number}`, "merges when ready")
      : undefined
  }
  if (level === "working") {
    const agents = plural(telemetry.backgroundAgents, "sub-agent")
    return now("working", "Working", `${agents} in the background`)
  }
  return checksFailed(session, telemetry)
    ? now("checks", "Checks failed", `#${telemetry.pullRequest?.number ?? ""}`)
    : leftToReview(telemetry)
}
