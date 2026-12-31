import {
  type Approval,
  attentionLevel,
  type CiState,
  plural,
  PROVIDER_NAMES,
  type Session,
  type ThreadStop,
  type ThreadTelemetry,
} from "@humanity/contracts"
import { requestLine, type RequestKind } from "@/features/review/inboxTriage"
import { formatWhen } from "@/features/session/usage"

export type NowKind =
  | Exclude<RequestKind, "tool">
  | "error"
  | "checks"
  | "working"
  | "agents"
  | "stuck"
  | "review"
  | "merging"
  | "later"
  | "limit"
  | "stopped"
  | "cli"
  | "merged"

export interface ThreadNow {
  readonly kind: NowKind
  readonly word: string
  readonly detail: string
  readonly more: number
  readonly progress?: { readonly done: number; readonly total: number }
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

export const shownKind = (kind: RequestKind): NowKind => (kind === "tool" ? "command" : kind)

const working = (telemetry: ThreadTelemetry | undefined): ThreadNow => {
  const stuck = telemetry?.stuck
  if (stuck != null) return now("stuck", "Stuck", `${stuck.command} failed ${stuck.count} times`)
  const progress = telemetry?.progress
  if (progress != null) {
    const { done, total, step } = progress
    return { ...now("working", `${done} of ${total}`, step), progress: { done, total } }
  }
  return now("working", "Working", telemetry?.activity ?? "")
}

const limitDetail = (stop: Extract<ThreadStop, { _tag: "limit" }>, at: Date): string => {
  if (stop.goesOnAt !== null) return `goes on at ${formatWhen(stop.goesOnAt, at)}`
  if (stop.resetsAt === null) return "reached"
  return Date.parse(stop.resetsAt) > at.getTime()
    ? `resets at ${formatWhen(stop.resetsAt, at)}`
    : "has reset"
}

const STOPPED_BY: Readonly<Record<ThreadStop["_tag"], string>> = {
  human: "by you",
  restart: "by a restart",
  limit: "",
}

const leftToReview = ({ toReview, pullRequest }: ThreadTelemetry): ThreadNow => {
  if (toReview !== null && toReview.files > 0) {
    const { files, additions, deletions } = toReview
    return now("review", "Review", `${plural(files, "file")} +${additions} −${deletions}`)
  }
  if (
    pullRequest?.own === true &&
    (pullRequest.state === "open" || pullRequest.state === "draft")
  ) {
    const { ci, number, state } = pullRequest
    const known = [...(state === "draft" ? ["draft"] : []), ...(ci === null ? [] : [CHECKS[ci]])]
    return now("review", "Review", `#${number} ${known.join(", ") || "open"}`)
  }
  return now("review", "Review", `${plural(toReview?.commits ?? 0, "commit")} not merged`)
}

const atRest = (
  session: Session,
  telemetry: ThreadTelemetry | undefined,
): ThreadNow | undefined => {
  const pullRequest = telemetry?.pullRequest?.own === true ? telemetry.pullRequest : undefined
  if (pullRequest?.mergesWhenReady === true && pullRequest.state !== "merged") {
    return now("merging", "Merging", `#${pullRequest.number}`)
  }
  if (session.status === "interrupted") {
    const stop = telemetry?.stopped
    return now("stopped", "Stopped", stop == null ? "" : STOPPED_BY[stop._tag])
  }
  return pullRequest?.state === "merged"
    ? now("merged", "Merged", `#${pullRequest.number}`)
    : undefined
}

export const threadNow = (
  session: Session,
  telemetry: ThreadTelemetry | undefined,
  requests: ReadonlyArray<Approval>,
  at = new Date(),
): ThreadNow | undefined => {
  if (session.status === "waiting_for_human") {
    const [first] = requests
    if (first === undefined) return now("question", "Asks", "Waiting for you")
    const { kind, word, detail } = requestLine(first)
    return now(shownKind(kind), word, detail, requests.length - 1)
  }
  if (session.status === "running") return working(telemetry)
  if (session.status === "ended") return undefined
  if (session.cliSince != null) {
    return now("cli", "In the terminal", `open in ${PROVIDER_NAMES[session.provider]}`)
  }
  if (session.status === "error") {
    const stop = telemetry?.stopped
    return stop?._tag === "limit"
      ? now("limit", "Limit", limitDetail(stop, at))
      : now("error", "Error", "Stopped before it finished")
  }
  if (session.goal === "waiting") return now("agents", "Goal", "waiting for its agents")
  if (session.startsAfter !== undefined) return now("later", "Not started", "waits for a thread")
  switch (attentionLevel(session, telemetry)) {
    case "needs-you":
      return now("checks", "Checks failed", `#${telemetry?.pullRequest?.number ?? ""}`)
    case "working": {
      const agents = telemetry?.backgroundAgents ?? 0
      return agents === 0
        ? now("working", "Working", "")
        : now("agents", "Agents", plural(agents, "sub-agent"))
    }
    case "review":
      return telemetry === undefined ? undefined : leftToReview(telemetry)
    case "recent":
      return atRest(session, telemetry)
  }
}
