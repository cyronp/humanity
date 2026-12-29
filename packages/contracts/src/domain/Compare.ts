import { Schema } from "effect"
import { ChecksOutcome, ChecksResult } from "./Checks.ts"
import { FileDiff } from "./Diff.ts"
import { WorkingTreeDiff } from "./Git.ts"
import { AgentProvider } from "./Provider.ts"
import { ReasoningEffort, Session, SessionId } from "./Session.ts"
import { UsageAmount } from "./Usage.ts"

export const COMPARE_RUNS = { min: 2, max: 4 } as const

export const CompareRunRequest = Schema.Struct({
  provider: AgentProvider,
  model: Schema.optional(Schema.String),
  effort: Schema.optional(ReasoningEffort),
  accountId: Schema.optional(Schema.String),
})
export type CompareRunRequest = typeof CompareRunRequest.Type

export const ArenaTamperedPath = Schema.Struct({
  path: Schema.String,
  kind: Schema.Literals(["test", "harness"]),
  change: Schema.Literals(["modified", "deleted"]),
})
export type ArenaTamperedPath = typeof ArenaTamperedPath.Type

export const ArenaSuiteComparison = Schema.Literals([
  "passed",
  "fixed",
  "regressed",
  "preexisting",
  "failed",
  "timeout",
  "untracked",
  "pending",
  "incomparable",
])
export type ArenaSuiteComparison = typeof ArenaSuiteComparison.Type

export const ArenaSuiteEvaluation = Schema.Struct({
  suite: Schema.String,
  baselineOutcome: Schema.NullOr(ChecksOutcome),
  candidate: Schema.NullOr(ChecksResult),
  comparison: ArenaSuiteComparison,
})
export type ArenaSuiteEvaluation = typeof ArenaSuiteEvaluation.Type

export const ArenaEvaluationState = Schema.Literals([
  "idle",
  "running",
  "completed",
  "interrupted",
  "skipped",
])
export type ArenaEvaluationState = typeof ArenaEvaluationState.Type

export const ArenaComparability = Schema.Literals(["comparable", "incomplete", "incomparable"])
export type ArenaComparability = typeof ArenaComparability.Type

export const ArenaCandidateEvaluation = Schema.Struct({
  state: ArenaEvaluationState,
  comparability: ArenaComparability,
  comparabilityNote: Schema.NullOr(Schema.String),
  freshness: Schema.Literals(["current", "outdated", "unknown"]),
  baselineTestsPreserved: Schema.Boolean,
  tamperedPaths: Schema.Array(ArenaTamperedPath),
  startedAt: Schema.NullOr(Schema.String),
  endedAt: Schema.NullOr(Schema.String),
  suites: Schema.Array(ArenaSuiteEvaluation),
  error: Schema.NullOr(Schema.String),
})
export type ArenaCandidateEvaluation = typeof ArenaCandidateEvaluation.Type

export const ArenaBaseline = Schema.Struct({
  state: Schema.Literals(["idle", "running", "completed", "failed", "interrupted"]),
  startedAt: Schema.NullOr(Schema.String),
  endedAt: Schema.NullOr(Schema.String),
  results: Schema.Array(ChecksResult),
  error: Schema.NullOr(Schema.String),
})
export type ArenaBaseline = typeof ArenaBaseline.Type

export const ArenaSuiteInfo = Schema.Struct({
  name: Schema.String,
  command: Schema.String,
  definitionChanged: Schema.Boolean,
})
export type ArenaSuiteInfo = typeof ArenaSuiteInfo.Type

export const ArenaDecision = Schema.Struct({
  kind: Schema.Literals(["kept", "applied", "combined"]),
  sessionId: Schema.NullOr(Schema.String),
  decidedAt: Schema.String,
  targetBranch: Schema.NullOr(Schema.String),
  recoveryRef: Schema.NullOr(Schema.String),
  sourceSessions: Schema.Array(Schema.String),
})
export type ArenaDecision = typeof ArenaDecision.Type

export const ArenaInfo = Schema.Struct({
  baseBranch: Schema.NullOr(Schema.String),
  suites: Schema.Array(ArenaSuiteInfo),
  baseline: ArenaBaseline,
  differences: Schema.Array(Schema.String),
  decision: Schema.NullOr(ArenaDecision),
})
export type ArenaInfo = typeof ArenaInfo.Type

export const CompareRun = Schema.Struct({
  session: Session,
  diff: Schema.NullOr(WorkingTreeDiff),
  amount: UsageAmount,
  workingMs: Schema.Number,
  lastMessage: Schema.NullOr(Schema.String),
  evaluation: Schema.optional(Schema.NullOr(ArenaCandidateEvaluation)),
})
export type CompareRun = typeof CompareRun.Type

export const GroupComparison = Schema.Struct({
  groupId: Schema.String,
  base: Schema.NullOr(Schema.String),
  runs: Schema.Array(CompareRun),
  arena: Schema.optional(Schema.NullOr(ArenaInfo)),
})
export type GroupComparison = typeof GroupComparison.Type

export const ArenaApplyPreview = Schema.Struct({
  groupId: Schema.String,
  sessionId: SessionId,
  baseBranch: Schema.NullOr(Schema.String),
  targetBranch: Schema.NullOr(Schema.String),
  baseCommit: Schema.String,
  currentHead: Schema.String,
  parentAdvanced: Schema.Boolean,
  parentDirtyFiles: Schema.Array(Schema.String),
  overlappingFiles: Schema.Array(Schema.String),
  files: Schema.Array(FileDiff),
  canApplyCleanly: Schema.Boolean,
  conflictDetail: Schema.NullOr(Schema.String),
  tamperedPaths: Schema.Array(ArenaTamperedPath),
})
export type ArenaApplyPreview = typeof ArenaApplyPreview.Type

export const ArenaApplyResult = Schema.Struct({
  groupId: Schema.String,
  sessionId: SessionId,
  targetBranch: Schema.NullOr(Schema.String),
  appliedFiles: Schema.Array(Schema.String),
  recoveryRef: Schema.NullOr(Schema.String),
})
export type ArenaApplyResult = typeof ArenaApplyResult.Type

export const ArenaCombinePick = Schema.Struct({
  filePath: Schema.NonEmptyString,
  sessionId: SessionId,
})
export type ArenaCombinePick = typeof ArenaCombinePick.Type
