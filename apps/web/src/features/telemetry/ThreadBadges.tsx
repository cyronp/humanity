import type { CiState, ThreadTelemetry } from "@humanity/contracts"
import { cn } from "cn"
import { GitPullRequest } from "lucide-react"

const CI_TONE: Readonly<Record<CiState, string>> = {
  passing: "bg-success",
  failing: "bg-destructive",
  pending: "border border-muted-foreground",
}

const CI_LABEL: Readonly<Record<CiState, string>> = {
  passing: "checks passing",
  failing: "checks failing",
  pending: "checks running",
}

type PullRequestTelemetry = NonNullable<ThreadTelemetry["pullRequest"]>

const pullRequestLabel = ({ number, state, ci }: PullRequestTelemetry): string =>
  state === "merged" || state === "closed" || ci === null
    ? `#${number} ${state}`
    : `#${number} ${state}, ${CI_LABEL[ci]}`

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

export function PullRequestDot({ telemetry }: { readonly telemetry: ThreadTelemetry | undefined }) {
  const pullRequest = telemetry?.pullRequest
  if (pullRequest == null) return null
  const tone =
    pullRequest.state === "merged"
      ? "bg-git-merged"
      : pullRequest.state === "closed"
        ? "bg-muted-foreground"
        : pullRequest.ci === null
          ? "bg-git-draft"
          : CI_TONE[pullRequest.ci]
  const label = pullRequestLabel(pullRequest)
  return (
    <span className="flex shrink-0 items-center gap-1 text-xs" title={label}>
      <span className={cn("size-1.5 rounded-full", tone)} aria-hidden />
      <span className="font-mono">#{pullRequest.number}</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}
