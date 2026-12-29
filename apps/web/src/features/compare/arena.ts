import type {
  ArenaBaseline,
  ArenaCandidateEvaluation,
  ArenaSuiteComparison,
  CompareRun,
  FileDiff,
  SessionId,
} from "@humanity/contracts"
import { countChanges } from "@humanity/diff"

export type ArenaTone = "success" | "destructive" | "warning" | "muted"

export const suiteStatusLabel = (comparison: ArenaSuiteComparison): string => {
  switch (comparison) {
    case "fixed":
      return "Fixed"
    case "passed":
      return "Passed"
    case "regressed":
      return "Regressed"
    case "preexisting":
      return "Baseline fail"
    case "failed":
      return "Failed"
    case "timeout":
      return "Timed out"
    case "untracked":
      return "Untracked"
    case "pending":
      return "Pending"
    case "incomparable":
      return "Incomparable"
  }
}

export const suiteTone = (comparison: ArenaSuiteComparison): ArenaTone => {
  switch (comparison) {
    case "fixed":
    case "passed":
      return "success"
    case "regressed":
    case "failed":
      return "destructive"
    case "preexisting":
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

export const baselineSummary = (
  baseline: ArenaBaseline | undefined,
  suiteCount: number,
): { readonly label: string; readonly tone: ArenaTone } => {
  if (suiteCount === 0) return { label: "No checks configured", tone: "muted" }
  if (baseline === undefined || baseline.state === "idle") {
    return { label: "Baseline not run", tone: "muted" }
  }
  if (baseline.state === "running") return { label: "Running baseline…", tone: "muted" }
  if (baseline.state === "interrupted") return { label: "Baseline interrupted", tone: "warning" }
  if (baseline.state === "failed") return { label: "Baseline error", tone: "destructive" }
  const failed = baseline.results.filter((item) => item.outcome !== "passed").length
  if (failed === 0) {
    return {
      label: `Baseline ${baseline.results.length}/${baseline.results.length} passed`,
      tone: "success",
    }
  }
  return {
    label: `Baseline ${failed} of ${baseline.results.length} failing`,
    tone: "warning",
  }
}

export const evaluationHeadline = (
  evaluation: ArenaCandidateEvaluation | null | undefined,
): { readonly label: string; readonly tone: ArenaTone } | undefined => {
  if (evaluation == null) return undefined
  if (evaluation.state === "running") return { label: "Verifying…", tone: "muted" }
  if (evaluation.state === "interrupted") return { label: "Interrupted", tone: "warning" }
  if (evaluation.comparability === "incomplete") return { label: "Incomplete", tone: "warning" }
  if (evaluation.comparability === "incomparable") return { label: "Incomparable", tone: "warning" }
  const regressed = evaluation.suites.filter((s) => s.comparison === "regressed").length
  if (regressed > 0) {
    return {
      label: `${regressed} ${regressed === 1 ? "regression" : "regressions"}`,
      tone: "destructive",
    }
  }
  const fixed = evaluation.suites.filter((s) => s.comparison === "fixed").length
  const passed = evaluation.suites.filter(
    (s) => s.comparison === "passed" || s.comparison === "fixed",
  ).length
  if (evaluation.suites.length > 0 && passed === evaluation.suites.length) {
    return {
      label: fixed > 0 ? `All passed (${fixed} fixed)` : "All passed",
      tone: "success",
    }
  }
  const failed = evaluation.suites.filter((s) => s.comparison === "failed").length
  if (failed > 0) return { label: `${failed} failed`, tone: "destructive" }
  const preexisting = evaluation.suites.filter((s) => s.comparison === "preexisting").length
  if (preexisting > 0) {
    return { label: `${passed}/${evaluation.suites.length} · baseline fail`, tone: "warning" }
  }
  return undefined
}

export interface CombinableSource {
  readonly sessionId: SessionId
  readonly added: number
  readonly removed: number
  readonly kind: FileDiff["kind"]
}

export interface CombinableFile {
  readonly filePath: string
  readonly sources: ReadonlyArray<CombinableSource>
}

export const collectCombinableFiles = (
  runs: ReadonlyArray<CompareRun>,
): ReadonlyArray<CombinableFile> => {
  const byPath = new Map<string, Array<CombinableSource>>()
  for (const run of runs) {
    if (run.session.status === "ended" || run.diff === null) continue
    for (const file of run.diff.files) {
      const counted = countChanges(file.hunks)
      const list = byPath.get(file.filePath) ?? []
      list.push({
        sessionId: run.session.id,
        added: counted.added,
        removed: counted.removed,
        kind: file.kind,
      })
      byPath.set(file.filePath, list)
    }
  }
  return [...byPath.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([filePath, sources]) => ({ filePath, sources }))
}
