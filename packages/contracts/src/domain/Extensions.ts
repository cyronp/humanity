import { Schema } from "effect"
import { HUMANITY_MCP_SERVER } from "./Policy.ts"
import { AgentProvider } from "./Provider.ts"

export const McpServerName = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,64}$/))
export type McpServerName = typeof McpServerName.Type

/**
 * A tool is called `mcp__<server>__<tool>`, so a name that holds `__` or ends in `_` would pass
 * for another server, and for what the human allowed or refused there.
 */
export const mcpServerNameProblem = (name: string): string | undefined => {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) {
    return 'Server names use letters, digits, "-" and "_" only, at most 64 characters.'
  }
  if (name.toLowerCase() === HUMANITY_MCP_SERVER) return `"${name}" is Humanity's own name.`
  return name.includes("__") || name.endsWith("_")
    ? 'A server name cannot have "__" in it or end in "_".'
    : undefined
}

/** Stands where a key was in an imported server's arguments or address. */
export const MCP_VALUE_TO_ENTER = "<value>"

export const SkillName = Schema.String.check(
  Schema.isPattern(/^(?=.{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/),
)
export type SkillName = typeof SkillName.Type

export const ExtensionSource = Schema.Literals(["humanity", "project"])
export type ExtensionSource = typeof ExtensionSource.Type

export const McpTransport = Schema.Union([
  Schema.TaggedStruct("stdio", {
    command: Schema.String,
    args: Schema.Array(Schema.String),
    env: Schema.Array(Schema.String),
  }),
  Schema.TaggedStruct("http", {
    url: Schema.String,
    headers: Schema.Array(Schema.String),
  }),
  Schema.TaggedStruct("sse", {
    url: Schema.String,
    headers: Schema.Array(Schema.String),
  }),
])
export type McpTransport = typeof McpTransport.Type

export const McpServer = Schema.Struct({
  name: Schema.String,
  source: ExtensionSource,
  enabled: Schema.Boolean,
  transport: McpTransport,
  signedIn: Schema.optional(Schema.Boolean),
  /** Set where the project it was asked for has it other than `enabled`. */
  inProject: Schema.optional(Schema.Boolean),
  /** Why agents do not get it although it is on. */
  problem: Schema.optional(Schema.String),
})
export type McpServer = typeof McpServer.Type

/** Whether new threads get this server; a project can differ from Settings. */
export const mcpServerIsOn = (
  server: Pick<McpServer, "name" | "source" | "enabled">,
  inProject: Readonly<Record<string, boolean>> = {},
): boolean => {
  const chosen = Object.hasOwn(inProject, server.name) ? inProject[server.name] : undefined
  // A repository's own servers run only once the project trusts them.
  return server.source === "project"
    ? server.enabled && chosen !== false
    : (chosen ?? server.enabled)
}

export const McpServerCheck = Schema.Union([
  Schema.TaggedStruct("Connected", { tools: Schema.NullOr(Schema.Int) }),
  /** `offered`: Humanity can sign in to it. Otherwise it wants a key in its headers. */
  Schema.TaggedStruct("NeedsSignIn", { offered: Schema.Boolean }),
  Schema.TaggedStruct("Failed", { reason: Schema.String }),
])
export type McpServerCheck = typeof McpServerCheck.Type

export const DiscoveredMcpSource = Schema.Struct({
  agent: Schema.String,
  file: Schema.String,
  project: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
})
export type DiscoveredMcpSource = typeof DiscoveredMcpSource.Type

export const DiscoveredMcpServer = Schema.Struct({
  name: Schema.String,
  transport: McpTransport,
  valuesToEnter: Schema.Array(Schema.String),
  envValues: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  headerValues: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  sources: Schema.Array(DiscoveredMcpSource),
})
export type DiscoveredMcpServer = typeof DiscoveredMcpServer.Type

export const EnvVarName = Schema.String.check(Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/))

export const HeaderName = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,128}$/),
)

export const McpUrl = Schema.String.check(Schema.isPattern(/^https?:\/\/[^\s]{1,2048}$/))

export const McpEnvInput = Schema.Struct({ name: EnvVarName, value: Schema.NullOr(Schema.String) })
export type McpEnvInput = typeof McpEnvInput.Type

export const McpHeaderInput = Schema.Struct({
  name: HeaderName,
  value: Schema.NullOr(Schema.String),
})
export type McpHeaderInput = typeof McpHeaderInput.Type

export const McpTransportInput = Schema.Union([
  Schema.TaggedStruct("stdio", {
    command: Schema.NonEmptyString,
    args: Schema.Array(Schema.String),
    env: Schema.Array(McpEnvInput),
  }),
  Schema.TaggedStruct("http", { url: McpUrl, headers: Schema.Array(McpHeaderInput) }),
  Schema.TaggedStruct("sse", { url: McpUrl, headers: Schema.Array(McpHeaderInput) }),
])
export type McpTransportInput = typeof McpTransportInput.Type

export const SkillSource = Schema.Literals(["humanity", "project", "user"])
export type SkillSource = typeof SkillSource.Type

export const Skill = Schema.Struct({
  name: Schema.String,
  description: Schema.String,
  source: SkillSource,
  invocation: Schema.String,
  instructions: Schema.NullOr(Schema.String),
  location: Schema.String,
  nativeTo: Schema.Array(AgentProvider),
  enabled: Schema.Boolean,
  /** Set where the project it was asked for has it other than `enabled`. */
  inProject: Schema.optional(Schema.Boolean),
  /** The agents that go on reading it while it is off: they can't be told not to. */
  keptBy: Schema.Array(AgentProvider),
})
export type Skill = typeof Skill.Type

/** Whether new threads get this skill; a project can differ from Settings. */
export const skillIsOn = (
  skill: Pick<Skill, "name" | "enabled">,
  inProject: Readonly<Record<string, boolean>> = {},
): boolean =>
  (Object.hasOwn(inProject, skill.name) ? inProject[skill.name] : undefined) ?? skill.enabled

export const SkillInput = Schema.Struct({
  name: SkillName,
  description: Schema.String.check(Schema.isPattern(/^[^\r\n]{1,1024}$/)),
  instructions: Schema.String,
})
export type SkillInput = typeof SkillInput.Type

export const Extensions = Schema.Struct({
  mcpServers: Schema.Array(McpServer),
  discoveredMcpServers: Schema.optional(Schema.Array(DiscoveredMcpServer)),
  skills: Schema.Array(Skill),
})
export type Extensions = typeof Extensions.Type

export const HUMANITY_PLUGIN_NAME = "humanity"
