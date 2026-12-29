import { Schema } from "effect"
import { ChecksOutcome, ChecksResult } from "./Checks.ts"
import { ProjectId } from "./Project.ts"
import { SessionId } from "./Session.ts"

export const MAX_SIMULATION_BRANCHES = 6

export const SimulatedBranch = Schema.Struct({
  branch: Schema.String,
  commit: Schema.String,
  sessionId: Schema.NullOr(SessionId),
  uncommittedFiles: Schema.Array(Schema.String),
})
export type SimulatedBranch = typeof SimulatedBranch.Type

export const SimulationStepOutcome = Schema.Literals(["merged", "conflict", "skipped"])
export type SimulationStepOutcome = typeof SimulationStepOutcome.Type

export const SimulationStep = Schema.Struct({
  branch: Schema.String,
  commit: Schema.String,
  outcome: SimulationStepOutcome,
  conflictingFiles: Schema.Array(Schema.String),
  detail: Schema.NullOr(Schema.String),
})
export type SimulationStep = typeof SimulationStep.Type

export const SimulationCheckCause = Schema.Literals([
  "passed",
  "baseline_failure",
  "combination_only",
  "branch_failure",
  "unknown",
])
export type SimulationCheckCause = typeof SimulationCheckCause.Type

export const SimulationSuiteResult = Schema.Struct({
  suite: Schema.String,
  result: ChecksResult,
  cause: SimulationCheckCause,
  baselineOutcome: Schema.NullOr(ChecksOutcome),
  individualOutcomes: Schema.Array(
    Schema.Struct({
      branch: Schema.String,
      outcome: Schema.NullOr(ChecksOutcome),
    }),
  ),
})
export type SimulationSuiteResult = typeof SimulationSuiteResult.Type

export const MergeSimulationStatus = Schema.Literals([
  "running",
  "passed",
  "conflict",
  "setup_error",
  "checks_failed",
  "cancelled",
  "interrupted",
])
export type MergeSimulationStatus = typeof MergeSimulationStatus.Type

export const SimulationCombination = Schema.Struct({
  id: Schema.String,
  branches: Schema.Array(Schema.String),
  kind: Schema.Literals(["full", "narrowed", "reordered"]),
  status: MergeSimulationStatus,
  steps: Schema.Array(SimulationStep),
  suites: Schema.Array(SimulationSuiteResult),
  error: Schema.NullOr(Schema.String),
  startedAt: Schema.String,
  endedAt: Schema.NullOr(Schema.String),
})
export type SimulationCombination = typeof SimulationCombination.Type

export const MergeSimulation = Schema.Struct({
  id: Schema.String,
  projectId: ProjectId,
  targetBranch: Schema.String,
  targetCommit: Schema.String,
  targetUncommittedFiles: Schema.Array(Schema.String),
  branches: Schema.Array(SimulatedBranch),
  status: MergeSimulationStatus,
  stale: Schema.Boolean,
  movedBranches: Schema.Array(Schema.String),
  steps: Schema.Array(SimulationStep),
  baseline: Schema.Array(ChecksResult),
  suites: Schema.Array(SimulationSuiteResult),
  combinations: Schema.Array(SimulationCombination),
  error: Schema.NullOr(Schema.String),
  startedAt: Schema.String,
  endedAt: Schema.NullOr(Schema.String),
})
export type MergeSimulation = typeof MergeSimulation.Type

export const MergeSimulationCandidate = Schema.Struct({
  branch: Schema.String,
  commit: Schema.String,
  isDefault: Schema.Boolean,
  isCurrent: Schema.Boolean,
  sessionId: Schema.NullOr(SessionId),
  sessionTitle: Schema.NullOr(Schema.String),
  uncommittedFiles: Schema.Array(Schema.String),
})
export type MergeSimulationCandidate = typeof MergeSimulationCandidate.Type
