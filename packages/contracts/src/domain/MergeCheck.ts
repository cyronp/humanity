import { Schema } from "effect"
import { ProjectId } from "./Project.ts"
import { SessionId } from "./Session.ts"

export const MAX_MERGED_BRANCHES = 6

export const MergeCandidate = Schema.Struct({
  branch: Schema.String,
  commit: Schema.String,
  isDefault: Schema.Boolean,
  isCurrent: Schema.Boolean,
  sessionId: Schema.NullOr(SessionId),
  sessionTitle: Schema.NullOr(Schema.String),
  uncommittedFiles: Schema.Array(Schema.String),
})
export type MergeCandidate = typeof MergeCandidate.Type

export const MergeStep = Schema.Struct({
  branch: Schema.String,
  commit: Schema.String,
  uncommittedFiles: Schema.Array(Schema.String),
  outcome: Schema.Literals(["merged", "conflict", "skipped"]),
  conflictingFiles: Schema.Array(Schema.String),
  /** What Git said, when it named no file. */
  detail: Schema.NullOr(Schema.String),
})
export type MergeStep = typeof MergeStep.Type

/** Whether branches merge one after the other, tried away from the branches themselves. */
export const MergeCheck = Schema.Struct({
  projectId: ProjectId,
  targetBranch: Schema.String,
  targetCommit: Schema.String,
  targetUncommittedFiles: Schema.Array(Schema.String),
  steps: Schema.Array(MergeStep),
})
export type MergeCheck = typeof MergeCheck.Type
