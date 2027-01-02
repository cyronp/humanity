import { Schema } from "effect"

/** The agents Humanity knows well enough to make them ask. */
export const BuiltInProvider = Schema.Literals(["claude-code", "codex", "kiro", "antigravity"])
export type BuiltInProvider = typeof BuiltInProvider.Type

/** `acp` is any agent the human added in Settings; the thread's model says which. */
export const ADDED_PROVIDER = "acp"

export const AgentProvider = Schema.Literals([...BuiltInProvider.literals, ADDED_PROVIDER])
export type AgentProvider = typeof AgentProvider.Type

export const DEFAULT_PROVIDER: AgentProvider = "claude-code"

export const ModelDefault = Schema.Struct({
  provider: AgentProvider,
  model: Schema.NullOr(Schema.String),
})
export type ModelDefault = typeof ModelDefault.Type

export const PROVIDER_NAMES: Readonly<Record<AgentProvider, string>> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  kiro: "Kiro",
  antigravity: "Antigravity",
  acp: "ACP agent",
}

export const isBuiltIn = (provider: AgentProvider): provider is BuiltInProvider =>
  provider !== ADDED_PROVIDER

/**
 * Nothing makes an added agent ask before it acts, so its threads run in Auto mode and no other.
 */
export const onlyInAuto = (provider: AgentProvider): boolean => !isBuiltIn(provider)

export const ONLY_IN_AUTO = "This agent can't be made to ask first, so it runs only in Auto mode."

export const DEFAULT_ACCOUNT = "default"

export const PROVIDER_STEERS: Readonly<Record<AgentProvider, boolean>> = {
  "claude-code": true,
  codex: true,
  kiro: true,
  antigravity: true,
  acp: false,
}
