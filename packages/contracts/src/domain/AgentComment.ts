import { Schema } from "effect"
import { AgentProvider } from "./Provider.ts"

export const AGENT_COMMENT_LIMITS = { perCall: 20, perThread: 200, body: 4_000 } as const

export const AgentComment = Schema.Struct({
  id: Schema.String,
  provider: AgentProvider,
  scope: Schema.Literals(["uncommitted", "branch"]),
  path: Schema.String,
  side: Schema.Literals(["new", "old"]),
  line: Schema.Int,
  lineText: Schema.String,
  body: Schema.String,
  createdAt: Schema.String,
})
export type AgentComment = typeof AgentComment.Type
