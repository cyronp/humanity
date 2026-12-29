import { Schema } from "effect"
import { ChecksOutcome, ChecksResult, ChecksTrigger } from "./Checks.ts"
import { FileDiff } from "./Diff.ts"
import { SessionId } from "./Session.ts"

export const REPLAY_KINDS = [
  "prompt",
  "turn",
  "tool",
  "decision",
  "edit",
  "checks",
  "capture",
  "checkpoint",
  "notice",
] as const
export const ReplayKind = Schema.Literals(REPLAY_KINDS)
export type ReplayKind = typeof ReplayKind.Type

export const REPLAY_KIND_LABELS: Readonly<Record<ReplayKind, string>> = {
  prompt: "Prompts",
  turn: "Turns",
  tool: "Tool calls",
  decision: "Decisions",
  edit: "Edits",
  checks: "Checks",
  capture: "Captures",
  checkpoint: "Checkpoints",
  notice: "Notices",
}

export const ReplayEntry = Schema.Struct({
  id: Schema.String,
  kind: ReplayKind,
  at: Schema.String,
  title: Schema.String,
  detail: Schema.NullOr(Schema.String),
  tone: Schema.Literals(["neutral", "good", "bad", "warning"]),
  messageId: Schema.NullOr(Schema.String),
  terminalId: Schema.NullOr(Schema.String),
  captureId: Schema.NullOr(Schema.String),
  /** Set on what can be restored or compared, not on what was only recorded. */
  revisionId: Schema.NullOr(Schema.String),
})
export type ReplayEntry = typeof ReplayEntry.Type

export const REPLAY_PAGE = 100

export const ReplayPage = Schema.Struct({
  entries: Schema.Array(ReplayEntry),
  /** Pass it back to read what came before. */
  before: Schema.NullOr(Schema.String),
  total: Schema.Int,
  restorable: Schema.Int,
})
export type ReplayPage = typeof ReplayPage.Type

export const RevisionCheck = Schema.Struct({
  runId: Schema.String,
  suite: Schema.String,
  definition: Schema.String,
  outcome: ChecksOutcome,
  trigger: ChecksTrigger,
  at: Schema.String,
  terminalId: Schema.NullOr(Schema.String),
  output: Schema.String,
})
export type RevisionCheck = typeof RevisionCheck.Type

export const ReplayRevision = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(["before_message", "after_turn"]),
  messageId: Schema.String,
  at: Schema.String,
  label: Schema.String,
  /** The human's message the thread can be forked from or rewound to, for this same state. */
  forkMessageId: Schema.NullOr(Schema.String),
  /** This is the state the thread is in now, as far as Humanity recorded. */
  latest: Schema.Boolean,
  available: Schema.Boolean,
  unavailableReason: Schema.NullOr(Schema.String),
  checks: Schema.Array(RevisionCheck),
})
export type ReplayRevision = typeof ReplayRevision.Type

export const RevisionComparison = Schema.Struct({
  from: ReplayRevision,
  to: ReplayRevision,
  files: Schema.Array(FileDiff),
  /** Why the files can't be compared, when a snapshot is gone. */
  gap: Schema.NullOr(Schema.String),
})
export type RevisionComparison = typeof RevisionComparison.Type

export const ReplayProbe = Schema.Struct({
  revisionId: Schema.String,
  outcome: Schema.NullOr(ChecksOutcome),
  result: Schema.NullOr(ChecksResult),
  error: Schema.NullOr(Schema.String),
  at: Schema.String,
})
export type ReplayProbe = typeof ReplayProbe.Type

export const InvestigationState = Schema.Literals([
  "running",
  "completed",
  "cancelled",
  "interrupted",
  "failed",
])
export type InvestigationState = typeof InvestigationState.Type

export const Investigation = Schema.Struct({
  id: Schema.String,
  sessionId: SessionId,
  suite: Schema.String,
  command: Schema.String,
  state: InvestigationState,
  probes: Schema.Array(ReplayProbe),
  lastPass: Schema.NullOr(Schema.String),
  firstFail: Schema.NullOr(Schema.String),
  /** Both were run again here, and no state Humanity kept lies between them. */
  conclusive: Schema.Boolean,
  note: Schema.NullOr(Schema.String),
  startedAt: Schema.String,
  endedAt: Schema.NullOr(Schema.String),
})
export type Investigation = typeof Investigation.Type

export const BreakInterval = Schema.Union([
  Schema.TaggedStruct("NoFailure", {}),
  Schema.TaggedStruct("NoPass", { firstFail: Schema.String }),
  Schema.TaggedStruct("Interval", {
    lastPass: Schema.String,
    firstFail: Schema.String,
    between: Schema.Array(Schema.String),
    /** The same state both passed and failed, so the edits may not be the cause. */
    inconsistent: Schema.Boolean,
  }),
])
export type BreakInterval = typeof BreakInterval.Type

export const BreakReport = Schema.Struct({
  suite: Schema.String,
  interval: BreakInterval,
  approved: Schema.Boolean,
  investigation: Schema.NullOr(Investigation),
})
export type BreakReport = typeof BreakReport.Type

interface Observed {
  readonly id: string
  readonly checks: ReadonlyArray<{
    readonly suite: string
    readonly definition: string
    readonly outcome: ChecksOutcome
  }>
}

/** The last pass and the first failure after it, for the newest failing run of one suite. */
export const breakInterval = (revisions: ReadonlyArray<Observed>, suite: string): BreakInterval => {
  const runs = revisions.flatMap((revision, index) =>
    revision.checks
      .filter(
        (check) =>
          check.suite === suite && (check.outcome === "passed" || check.outcome === "failed"),
      )
      .map((check) => ({ ...check, index, id: revision.id })),
  )
  const newest = runs.findLast((run) => run.outcome === "failed")
  if (newest === undefined) return { _tag: "NoFailure" }
  // A changed command tests something else, so only runs of the same one are compared.
  const same = runs.filter((run) => run.definition === newest.definition)
  const until = same.slice(0, same.lastIndexOf(newest) + 1)
  const pass = until.findLast((run) => run.outcome === "passed")
  if (pass === undefined) {
    return { _tag: "NoPass", firstFail: until.find((run) => run.outcome === "failed")!.id }
  }
  const fail = until.slice(until.lastIndexOf(pass) + 1).find((run) => run.outcome === "failed")!
  const outcomes = (index: number) =>
    new Set(same.filter((run) => run.index === index).map((run) => run.outcome))
  return {
    _tag: "Interval",
    lastPass: pass.id,
    firstFail: fail.id,
    between: revisions.slice(pass.index + 1, fail.index).map((revision) => revision.id),
    inconsistent: outcomes(pass.index).size > 1 || outcomes(fail.index).size > 1,
  }
}

export interface SearchState {
  readonly low: number
  readonly high: number
}

/** The next state to test between a pass at `low` and a failure at `high`. */
export const nextProbe = ({ low, high }: SearchState): number | undefined =>
  high - low <= 1 ? undefined : Math.floor((low + high) / 2)
