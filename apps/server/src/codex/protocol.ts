import { Schema } from "effect"

const nullable = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema))

export const InitializeResponse = Schema.Struct({
  userAgent: Schema.String,
  codexHome: nullable(Schema.String),
})

export const AccountResponse = Schema.Struct({
  account: Schema.NullOr(
    Schema.Struct({
      type: Schema.String,
      email: nullable(Schema.String),
      planType: nullable(Schema.String),
    }),
  ),
})
export type AccountResponse = typeof AccountResponse.Type

export const ModelListResponse = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      model: Schema.String,
      displayName: Schema.String,
      description: Schema.optional(Schema.String),
      hidden: Schema.optional(Schema.Boolean),
      isDefault: Schema.optional(Schema.Boolean),
      supportedReasoningEfforts: nullable(
        Schema.Array(Schema.Struct({ reasoningEffort: Schema.String })),
      ),
    }),
  ),
  nextCursor: nullable(Schema.String),
})
export type ModelListResponse = typeof ModelListResponse.Type

const RateLimitWindow = Schema.Struct({
  usedPercent: Schema.Number,
  windowDurationMins: nullable(Schema.Number),
  resetsAt: nullable(Schema.Number),
})
export type RateLimitWindow = typeof RateLimitWindow.Type

const RateLimitSnapshot = Schema.Struct({
  limitId: nullable(Schema.String),
  limitName: nullable(Schema.String),
  primary: nullable(RateLimitWindow),
  secondary: nullable(RateLimitWindow),
})
export type RateLimitSnapshot = typeof RateLimitSnapshot.Type

export const RateLimitsResponse = Schema.Struct({
  rateLimits: RateLimitSnapshot,
  rateLimitsByLimitId: nullable(
    Schema.Record(Schema.String, Schema.UndefinedOr(Schema.NullOr(RateLimitSnapshot))),
  ),
})
export type RateLimitsResponse = typeof RateLimitsResponse.Type

export const ThreadResponse = Schema.Struct({
  thread: Schema.Struct({ id: Schema.String }),
  model: Schema.String,
  reasoningEffort: nullable(Schema.String),
})

export const TurnResponse = Schema.Struct({ turn: Schema.Struct({ id: Schema.String }) })

export const ConfigResponse = Schema.Struct({
  config: Schema.Struct({
    mcp_servers: nullable(Schema.Record(Schema.String, Schema.Unknown)),
  }),
})

const TokenBreakdown = Schema.Struct({
  totalTokens: Schema.Number,
  inputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
  cacheWriteInputTokens: Schema.optional(Schema.Number),
  outputTokens: Schema.Number,
})
export type TokenBreakdown = typeof TokenBreakdown.Type

export const TokenUsageUpdated = Schema.Struct({
  tokenUsage: Schema.Struct({
    total: TokenBreakdown,
    last: TokenBreakdown,
    modelContextWindow: nullable(Schema.Number),
  }),
})

export const PatchChange = Schema.Struct({
  path: Schema.String,
  kind: Schema.Struct({ type: Schema.String, move_path: nullable(Schema.String) }),
  diff: Schema.String,
})

export const ThreadItem = Schema.Struct({
  type: Schema.String,
  id: Schema.String,
  text: nullable(Schema.String),
  summary: nullable(Schema.Array(Schema.String)),
  content: nullable(Schema.Array(Schema.Unknown)),
  command: nullable(Schema.String),
  cwd: nullable(Schema.String),
  aggregatedOutput: nullable(Schema.String),
  exitCode: nullable(Schema.Number),
  changes: Schema.optional(Schema.Array(PatchChange)),
  server: nullable(Schema.String),
  tool: nullable(Schema.String),
  arguments: Schema.optional(Schema.Unknown),
  result: nullable(Schema.Struct({ content: Schema.Array(Schema.Unknown) })),
  error: nullable(Schema.Struct({ message: Schema.String })),
  query: nullable(Schema.String),
  path: nullable(Schema.String),
  prompt: nullable(Schema.String),
  contentItems: nullable(Schema.Array(Schema.Unknown)),
  success: nullable(Schema.Boolean),
  status: Schema.optional(Schema.String),
})
export type ThreadItem = typeof ThreadItem.Type

export const ItemNotification = Schema.Struct({ item: ThreadItem })

export const PatchUpdated = Schema.Struct({
  itemId: Schema.String,
  changes: Schema.Array(PatchChange),
})

export const RequestResolved = Schema.Struct({
  requestId: Schema.Union([Schema.String, Schema.Number]),
})

export const AgentMessageDelta = Schema.Struct({ delta: Schema.String })

export const CommandOutputDelta = Schema.Struct({
  itemId: Schema.String,
  delta: Schema.String,
})

export const ReasoningDelta = Schema.Struct({ delta: Schema.String })

export const PlanUpdated = Schema.Struct({
  plan: Schema.Array(Schema.Struct({ step: Schema.String, status: Schema.String })),
})

export const TurnCompleted = Schema.Struct({
  turn: Schema.Struct({
    id: Schema.String,
    status: Schema.String,
    error: nullable(Schema.Struct({ message: Schema.String })),
    durationMs: nullable(Schema.Number),
  }),
})

export const ApprovalRequest = Schema.Struct({
  itemId: Schema.String,
  approvalId: nullable(Schema.String),
  kind: nullable(Schema.String),
  reason: nullable(Schema.String),
  command: nullable(Schema.String),
  cwd: nullable(Schema.String),
  networkApprovalContext: nullable(Schema.Struct({ host: Schema.String })),
})

export const UserInputRequest = Schema.Struct({
  itemId: Schema.String,
  questions: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      header: Schema.String,
      question: Schema.String,
      options: nullable(
        Schema.Array(Schema.Struct({ label: Schema.String, description: Schema.String })),
      ),
    }),
  ),
})

export const ElicitationRequest = Schema.Struct({
  serverName: Schema.String,
  mode: Schema.String,
  message: Schema.optional(Schema.String),
  url: nullable(Schema.String),
  requestedSchema: Schema.optional(Schema.Unknown),
  _meta: Schema.optional(Schema.Unknown),
})
