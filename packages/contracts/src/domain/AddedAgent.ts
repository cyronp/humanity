import { Schema } from "effect"
import { ProviderConnection } from "./ProviderAccount.ts"
import { TerminalInfo } from "./Terminal.ts"

export const MAX_ADDED_AGENT_NAME = 40

/** A way the agent itself offers to sign in: in the browser, or in a terminal. */
export const AgentSignIn = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
})
export type AgentSignIn = typeof AgentSignIn.Type

/** Signed in, or going on in a terminal. */
export const AgentSignInStarted = Schema.TaggedUnion({
  Done: {},
  InTerminal: { terminal: TerminalInfo },
})
export type AgentSignInStarted = typeof AgentSignInStarted.Type

/** An agent the human added in Settings. It speaks ACP, and Humanity can't make it ask first. */
export const AddedAgent = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  command: Schema.String,
  version: Schema.NullOr(Schema.String),
  /** The newer version the public list has. */
  newer: Schema.NullOr(Schema.String),
  connection: ProviderConnection,
  signIns: Schema.Array(AgentSignIn),
})
export type AddedAgent = typeof AddedAgent.Type

export const ListedAgent = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  version: Schema.String,
  description: Schema.String,
  website: Schema.NullOr(Schema.String),
  /** Why it can't be added on this computer. */
  problem: Schema.NullOr(Schema.String),
})
export type ListedAgent = typeof ListedAgent.Type

export const AddedAgentSource = Schema.TaggedUnion({
  Listed: { id: Schema.String },
  Command: { name: Schema.String, command: Schema.String },
})
export type AddedAgentSource = typeof AddedAgentSource.Type

/** A thread on an added agent says which one in its model: "goose", or "goose/gpt-5". */
export const addedAgentIn = (model: string | null | undefined): string | undefined =>
  model?.split("/", 1)[0]?.trim() || undefined

export const addedAgentModel = (model: string | null | undefined): string | undefined => {
  const slash = model?.indexOf("/") ?? -1
  return slash === -1 ? undefined : model?.slice(slash + 1).trim() || undefined
}
