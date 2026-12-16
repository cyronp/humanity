import type { CiState, ThreadTelemetry } from "@humanity/contracts"
import { cn } from "cn"
import { Hand } from "lucide-react"

const CI_TONE: Readonly<Record<CiState, string>> = {
  passing: "bg-emerald-500",
  failing: "bg-red-500",
  pending: "bg-amber-500",
}

const CI_LABEL: Readonly<Record<CiState, string>> = {
  passing: "checks passing",
  failing: "checks failing",
  pending: "checks running",
}

export function DiffStat({
  telemetry,
  className,
}: {
  readonly telemetry: ThreadTelemetry | undefined
  readonly className?: string
}) {
  const diff = telemetry?.diff
  if (diff == null) return null
  return (
    <span
      className={cn("shrink-0 font-mono text-[11px] whitespace-nowrap", className)}
      title={`${diff.files} file${diff.files === 1 ? "" : "s"} changed, not committed`}
    >
      <span className="text-emerald-600 dark:text-emerald-400">+{diff.additions}</span>{" "}
      <span className="text-red-600 dark:text-red-400">−{diff.deletions}</span>
    </span>
  )
}

export function PullRequestDot({ telemetry }: { readonly telemetry: ThreadTelemetry | undefined }) {
  const pullRequest = telemetry?.pullRequest
  if (pullRequest == null) return null
  const tone =
    pullRequest.state === "merged"
      ? "bg-violet-500"
      : pullRequest.state === "closed"
        ? "bg-muted-foreground"
        : pullRequest.ci === null
          ? "bg-sky-500"
          : CI_TONE[pullRequest.ci]
  const label =
    pullRequest.state === "merged" || pullRequest.state === "closed"
      ? `#${pullRequest.number} ${pullRequest.state}`
      : `#${pullRequest.number} ${pullRequest.state}${pullRequest.ci === null ? "" : `, ${CI_LABEL[pullRequest.ci]}`}`
  return (
    <span className="flex shrink-0 items-center gap-1 text-[11px]" title={label}>
      <span className={cn("size-1.5 rounded-full", tone)} aria-hidden />
      <span className="font-mono">#{pullRequest.number}</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}

export function PendingPill({ telemetry }: { readonly telemetry: ThreadTelemetry | undefined }) {
  const pending = telemetry?.pending ?? 0
  if (pending === 0) return null
  return (
    <span
      className="flex shrink-0 items-center gap-0.5 rounded-full bg-warning/15 px-1.5 text-[11px] font-medium text-warning"
      title={`${pending} request${pending === 1 ? "" : "s"} waiting for you`}
    >
      <Hand className="size-3" aria-hidden />
      {pending}
      <span className="sr-only"> waiting for you</span>
    </span>
  )
}

export function ActivityLine({ telemetry }: { readonly telemetry: ThreadTelemetry | undefined }) {
  const activity = telemetry?.activity
  if (activity == null) return null
  return (
    <span className="truncate text-xs text-muted-foreground italic" title={activity}>
      {activity}…
    </span>
  )
}
