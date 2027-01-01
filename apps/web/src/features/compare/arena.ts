import type { ArenaCandidateEvaluation, ArenaSuiteComparison } from "@humanity/contracts"

export type ArenaTone = "success" | "destructive" | "warning" | "muted"

export const suiteStatusLabel = (comparison: ArenaSuiteComparison): string => {
  switch (comparison) {
    case "passed":
      return "Passed"
    case "failed":
      return "Failed"
    case "timeout":
      return "Timed out"
    case "untracked":
      return "Untracked"
    case "pending":
      return "Pending"
    case "incomparable":
      return "Not comparable"
  }
}

export const suiteTone = (comparison: ArenaSuiteComparison): ArenaTone => {
  switch (comparison) {
    case "passed":
      return "success"
    case "failed":
      return "destructive"
    case "timeout":
    case "untracked":
    case "incomparable":
      return "warning"
    case "pending":
      return "muted"
  }
}

export const toneTextClass = (tone: ArenaTone): string => {
  switch (tone) {
    case "success":
      return "text-success"
    case "destructive":
      return "text-destructive"
    case "warning":
      return "text-warning"
    case "muted":
      return "text-muted-foreground"
  }
}

export const tonePillClass = (tone: ArenaTone): string => {
  switch (tone) {
    case "success":
      return "bg-success/12 text-success"
    case "destructive":
      return "bg-destructive/12 text-destructive"
    case "warning":
      return "bg-warning/15 text-warning"
    case "muted":
      return "bg-muted text-muted-foreground"
  }
}

export const evaluationHeadline = (
  evaluation: ArenaCandidateEvaluation | null | undefined,
): { readonly label: string; readonly tone: ArenaTone } | undefined => {
  if (evaluation == null) return undefined
  if (evaluation.state === "running") return { label: "Verifying…", tone: "muted" }
  if (evaluation.state === "interrupted") return { label: "Interrupted", tone: "warning" }
  if (evaluation.comparability === "incomplete") return { label: "Incomplete", tone: "warning" }
  if (evaluation.comparability === "incomparable")
    return { label: "Not comparable", tone: "warning" }
  const failed = evaluation.suites.filter((s) => s.comparison === "failed").length
  if (failed > 0) return { label: `${failed} failed`, tone: "destructive" }
  if (
    evaluation.suites.length > 0 &&
    evaluation.suites.every(({ comparison }) => comparison === "passed")
  ) {
    return { label: "All passed", tone: "success" }
  }
  return undefined
}
