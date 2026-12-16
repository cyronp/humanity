import { Schema } from "effect"
import { ApprovalDecision } from "./Approval.ts"
import { Autonomy } from "./Policy.ts"
import { ProjectId } from "./Project.ts"
import { SessionId } from "./Session.ts"

export const DecisionMaker = Schema.Literals([
  "mode",
  "always",
  "rule",
  "human",
  "humanity",
  "expired",
])
export type DecisionMaker = typeof DecisionMaker.Type

export const DECISION_MAKER_LABELS: Readonly<Record<DecisionMaker, string>> = {
  mode: "The thread's mode",
  always: "Always allow",
  rule: "A rule of the project",
  human: "You",
  humanity: "Humanity's rules",
  expired: "Nobody (expired)",
}

export const DecisionRecord = Schema.Struct({
  id: Schema.String,
  sessionId: SessionId,
  projectId: ProjectId,
  threadTitle: Schema.NullOr(Schema.String),
  projectName: Schema.NullOr(Schema.String),
  toolName: Schema.String,
  summary: Schema.String,
  decision: ApprovalDecision,
  decidedBy: DecisionMaker,
  autonomy: Autonomy,
  sensitivePath: Schema.NullOr(Schema.String),
  message: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
})
export type DecisionRecord = typeof DecisionRecord.Type

export const MAX_DECISIONS_PAGE = 500

export const DecisionQuery = Schema.Struct({
  projectId: Schema.optional(ProjectId),
  sessionId: Schema.optional(SessionId),
  before: Schema.optional(Schema.String),
  limit: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_DECISIONS_PAGE })),
  ),
})
export type DecisionQuery = typeof DecisionQuery.Type

const csvCell = (value: string | null): string => {
  if (value === null) return ""
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded
}

export const decisionsToCsv = (records: ReadonlyArray<DecisionRecord>): string => {
  const header = [
    "time",
    "project",
    "thread",
    "tool",
    "call",
    "decision",
    "decided by",
    "mode",
    "sensitive file",
    "message",
  ]
  const rows = records.map((record) =>
    [
      record.createdAt,
      record.projectName,
      record.threadTitle,
      record.toolName,
      record.summary,
      record.decision,
      record.decidedBy,
      record.autonomy,
      record.sensitivePath,
      record.message,
    ]
      .map(csvCell)
      .join(","),
  )
  return [header.join(","), ...rows].join("\r\n") + "\r\n"
}
