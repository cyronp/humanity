import type { CiState, ThreadTelemetry } from "@humanity/contracts"
import { cn } from "cn"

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
  const label =
    pullRequest.state === "merged" || pullRequest.state === "closed"
      ? `#${pullRequest.number} ${pullRequest.state}`
      : `#${pullRequest.number} ${pullRequest.state}${pullRequest.ci === null ? "" : `, ${CI_LABEL[pullRequest.ci]}`}`
  return (
    <span className="flex shrink-0 items-center gap-1 text-xs" title={label}>
      <span className={cn("size-1.5 rounded-full", tone)} aria-hidden />
      <span className="font-mono">#{pullRequest.number}</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}
