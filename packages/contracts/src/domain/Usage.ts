import { Schema } from "effect"
import { ProjectId } from "./Project.ts"
import { AgentProvider } from "./Provider.ts"
import { SessionId } from "./Session.ts"
import { ThreadTimeSpent, TimeSpent } from "./TimeSpent.ts"

export const UsageAmount = Schema.Struct({
  turns: Schema.Number,
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cacheReadTokens: Schema.Number,
  cacheCreationTokens: Schema.Number,
  costUsd: Schema.NullOr(Schema.Number),
})
export type UsageAmount = typeof UsageAmount.Type

export const PlanWindowName = Schema.Literals(["five_hour", "seven_day"])
export type PlanWindowName = typeof PlanWindowName.Type

export const CliConversation = Schema.Struct({
  conversationId: Schema.String,
  provider: AgentProvider,
  folder: Schema.NullOr(Schema.String),
  lastAt: Schema.String,
})
export type CliConversation = typeof CliConversation.Type

export const UsageReport = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  totals: UsageAmount,
  threads: Schema.Number,
  byDay: Schema.Array(
    Schema.Struct({ day: Schema.String, provider: AgentProvider, amount: UsageAmount }),
  ),
  byHour: Schema.Array(
    Schema.Struct({ hour: Schema.String, provider: AgentProvider, amount: UsageAmount }),
  ),
  byProvider: Schema.Array(Schema.Struct({ provider: AgentProvider, amount: UsageAmount })),
  byModel: Schema.Array(
    Schema.Struct({
      model: Schema.NullOr(Schema.String),
      providers: Schema.Array(AgentProvider),
      amount: UsageAmount,
    }),
  ),
  byProject: Schema.Array(
    Schema.Struct({
      projectId: Schema.NullOr(ProjectId),
      folder: Schema.NullOr(Schema.String),
      amount: UsageAmount,
    }),
  ),
  bySession: Schema.Array(
    Schema.Struct({
      sessionId: Schema.NullOr(SessionId),
      projectId: Schema.NullOr(ProjectId),
      cli: Schema.NullOr(CliConversation),
      amount: UsageAmount,
    }),
  ),
  cli: Schema.Struct({ counted: Schema.Boolean, reading: Schema.Boolean }),
  time: Schema.optional(TimeSpent),
  timeBySession: Schema.optional(Schema.Array(ThreadTimeSpent)),
  limits: Schema.Array(
    Schema.Struct({
      provider: AgentProvider,
      accountKey: Schema.String,
      window: PlanWindowName,
      utilization: Schema.Number,
      resetsAt: Schema.NullOr(Schema.String),
      sampledAt: Schema.String,
    }),
  ),
})
export type UsageReport = typeof UsageReport.Type

export const totalTokens = (amount: UsageAmount): number =>
  amount.inputTokens + amount.outputTokens + amount.cacheReadTokens + amount.cacheCreationTokens

export const usageModelKey = (model: string): string =>
  model
    .toLowerCase()
    .replace(/\[[^[\]]*\]/g, "")
    .replace(/^(?:[a-z]+\.)*anthropic\./, "")
    .replace(/[-@]\d{8}.*$/, "")
    .replace(/-thinking$/, "")
    .replace(/\./g, "-")

export const USAGE_TOP = 10
