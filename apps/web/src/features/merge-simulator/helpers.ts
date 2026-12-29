import type {
  MergeSimulation,
  MergeSimulationStatus,
  SimulationCheckCause,
} from "@humanity/contracts"

export type SimTone = "success" | "destructive" | "warning" | "muted"

export const simulationStatusLabel = (status: MergeSimulationStatus): string => {
  switch (status) {
    case "running":
      return "Trying the merge…"
    case "passed":
      return "They go together"
    case "conflict":
      return "They conflict"
    case "setup_error":
      return "Could not be tried"
    case "checks_failed":
      return "Checks failed"
    case "cancelled":
      return "Stopped"
    case "interrupted":
      return "Interrupted"
  }
}

export const simulationStatusTone = (status: MergeSimulationStatus): SimTone => {
  switch (status) {
    case "passed":
      return "success"
    case "conflict":
    case "checks_failed":
    case "setup_error":
      return "destructive"
    case "cancelled":
    case "interrupted":
      return "warning"
    case "running":
      return "muted"
  }
}

export const causeLabel = (cause: SimulationCheckCause): string => {
  switch (cause) {
    case "passed":
      return "Passed"
    case "baseline_failure":
      return "Already failed before"
    case "combination_only":
      return "Failed only in combination"
    case "branch_failure":
      return "Fails on one branch alone"
    case "unknown":
      return "Cause unknown"
  }
}

export const causeTone = (cause: SimulationCheckCause): SimTone => {
  switch (cause) {
    case "passed":
      return "success"
    case "combination_only":
    case "branch_failure":
      return "destructive"
    case "baseline_failure":
    case "unknown":
      return "warning"
  }
}

export const reorderBranches = (
  branches: ReadonlyArray<string>,
  index: number,
  direction: "up" | "down",
): ReadonlyArray<string> => {
  const target = direction === "up" ? index - 1 : index + 1
  if (index < 0 || index >= branches.length || target < 0 || target >= branches.length) {
    return branches
  }
  const next = [...branches]
  const [moved] = next.splice(index, 1)
  if (moved !== undefined) next.splice(target, 0, moved)
  return next
}

export const excludedUncommittedSummary = (
  simulation: Pick<MergeSimulation, "targetBranch" | "targetUncommittedFiles" | "branches">,
): ReadonlyArray<{ readonly branch: string; readonly files: ReadonlyArray<string> }> => {
  const list: Array<{ readonly branch: string; readonly files: ReadonlyArray<string> }> = []
  if (simulation.targetUncommittedFiles.length > 0) {
    list.push({ branch: simulation.targetBranch, files: simulation.targetUncommittedFiles })
  }
  for (const item of simulation.branches) {
    if (item.uncommittedFiles.length > 0) {
      list.push({ branch: item.branch, files: item.uncommittedFiles })
    }
  }
  return list
}

export const buildInvestigationDraft = (simulation: MergeSimulation): string => {
  const lines: Array<string> = [
    `Investigate a merge simulation failure on \`${simulation.targetBranch}\` (${simulation.targetCommit.slice(0, 8)}).`,
    "",
    "Proposed branch order:",
    ...simulation.branches.map(
      (item, index) => `${index + 1}. \`${item.branch}\` (${item.commit.slice(0, 8)})`,
    ),
    "",
  ]

  const conflictStep = simulation.steps.find((step) => step.outcome === "conflict")
  if (conflictStep !== undefined) {
    lines.push(`Git conflict while merging \`${conflictStep.branch}\`:`)
    if (conflictStep.conflictingFiles.length > 0) {
      for (const file of conflictStep.conflictingFiles) lines.push(`- \`${file}\``)
    } else if (conflictStep.detail !== null) {
      lines.push(conflictStep.detail)
    }
    lines.push("")
  }

  const failedSuites = simulation.suites.filter((suite) => suite.result.outcome !== "passed")
  if (failedSuites.length > 0) {
    lines.push("Failing checks in combination:")
    for (const suite of failedSuites) {
      lines.push(`- \`${suite.suite}\` (${causeLabel(suite.cause)}): \`${suite.result.command}\``)
      const excerpt = suite.result.output.trim()
      if (excerpt !== "") {
        lines.push("```text", excerpt.slice(-800), "```")
      }
    }
    lines.push("")
  }

  if (simulation.combinations.length > 1) {
    lines.push("Combinations already tested:")
    for (const combo of simulation.combinations) {
      lines.push(`- ${combo.branches.join(" + ")}: ${simulationStatusLabel(combo.status)}`)
    }
    lines.push("")
  }

  lines.push(
    "Work in a separate worktree without modifying the original branch tips. Identify the root cause and propose a minimal fix.",
  )
  return lines.join("\n")
}
