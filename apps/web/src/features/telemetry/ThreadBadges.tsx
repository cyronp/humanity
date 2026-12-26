import type { CiState, ThreadTelemetry } from "@humanity/contracts"
import { cn } from "cn"
import { GitPullRequest } from "lucide-react"

const CI_LABEL: Readonly<Record<CiState, string>> = {
  passing: "checks passing",
  failing: "checks failing",
  pending: "checks running",
}

type PullRequestTelemetry = NonNullable<ThreadTelemetry["pullRequest"]>

const pullRequestLabel = ({ number, state, ci, mergesWhenReady }: PullRequestTelemetry): string =>
  state === "merged" || state === "closed"
    ? `#${number} ${state}`
    : [
        `#${number} ${state}`,
        ...(ci === null ? [] : [CI_LABEL[ci]]),
        ...(mergesWhenReady ? ["merges when ready"] : []),
      ].join(", ")

const ICON_TONE: Readonly<Record<CiState, string>> = {
  passing: "text-success",
  failing: "text-destructive",
  pending: "text-muted-foreground",
}

export function PullRequestIcon({
  telemetry,
}: {
  readonly telemetry: ThreadTelemetry | undefined
}) {
  const pullRequest = telemetry?.pullRequest
  if (pullRequest == null) return null
  const { state, ci } = pullRequest
  const label = `Pull request ${pullRequestLabel(pullRequest)}`
  return (
    <span
      className={cn(
        "shrink-0",
        state === "merged"
          ? "text-git-merged"
          : state === "closed" || ci === null
            ? "text-muted-foreground"
            : ICON_TONE[ci],
      )}
      title={label}
    >
      <GitPullRequest className="size-3.5" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  )
}
