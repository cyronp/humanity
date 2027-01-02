import { type McpServer, mcpServerNameProblem, type McpTransportInput } from "@humanity/contracts"
import type { AgentMcpServer } from "../agent/AgentRunner.ts"
import { isRecord } from "../unknown.ts"

export type McpConfig =
  | {
      readonly _tag: "stdio"
      readonly command: string
      readonly args: ReadonlyArray<string>
      readonly env: Readonly<Record<string, string>>
    }
  | {
      readonly _tag: "http" | "sse"
      readonly url: string
      readonly headers: Readonly<Record<string, string>>
    }

const stringMap = (value: unknown): Record<string, string> => {
  if (!isRecord(value)) return {}
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") out[key] = item
    else if (typeof item === "number" || typeof item === "boolean") out[key] = String(item)
  }
  return out
}

export const readMcpConfig = (raw: unknown): McpConfig | undefined => {
  if (!isRecord(raw)) return undefined
  const named = raw["type"]
  const type = named === "streamable-http" || named === "streamableHttp" ? "http" : named
  if ((type === undefined || type === "stdio") && typeof raw["command"] === "string") {
    const args = Array.isArray(raw["args"])
      ? raw["args"].filter((arg): arg is string => typeof arg === "string")
      : []
    return { _tag: "stdio", command: raw["command"], args, env: stringMap(raw["env"]) }
  }
  if (typeof raw["url"] === "string") {
    const tag = type === "sse" ? "sse" : type === undefined || type === "http" ? "http" : undefined
    if (tag === undefined) return undefined
    return { _tag: tag, url: raw["url"], headers: stringMap(raw["headers"]) }
  }
  return undefined
}

export const writeMcpConfig = (config: McpConfig): Record<string, unknown> =>
  config._tag === "stdio"
    ? { type: "stdio", command: config.command, args: config.args, env: config.env }
    : { type: config._tag, url: config.url, headers: config.headers }

export const readMcpServers = (document: unknown): ReadonlyArray<[string, McpConfig]> => {
  if (!isRecord(document) || !isRecord(document["mcpServers"])) return []
  return Object.entries(document["mcpServers"]).flatMap(([name, raw]) => {
    const config = readMcpConfig(raw)
    return config === undefined ? [] : [[name, config] as [string, McpConfig]]
  })
}

export const mcpServerView = (
  name: string,
  config: McpConfig,
  source: McpServer["source"],
  enabled: boolean,
): McpServer => ({
  name,
  source,
  enabled,
  ...problemOf(name, config),
  transport:
    config._tag === "stdio"
      ? {
          _tag: "stdio",
          command: config.command,
          args: [...config.args],
          env: Object.keys(config.env),
        }
      : { _tag: config._tag, url: config.url, headers: Object.keys(config.headers) },
})

type Entry = { readonly name: string; readonly value: string | null }

const resolveEntries = (
  entries: ReadonlyArray<Entry>,
  previous: Readonly<Record<string, string>>,
  what: string,
): { readonly values: Record<string, string> } | { readonly error: string } => {
  const values: Record<string, string> = {}
  for (const entry of entries) {
    if (Object.hasOwn(values, entry.name))
      return { error: `The ${what} ${entry.name} is listed twice.` }
    const value = entry.value ?? previous[entry.name]
    if (value === undefined) return { error: `Enter a value for the ${what} ${entry.name}.` }
    values[entry.name] = value
  }
  return { values }
}

export const mcpConfigFromInput = (
  input: McpTransportInput,
  previous: McpConfig | undefined,
): { readonly config: McpConfig } | { readonly error: string } => {
  if (input._tag === "stdio") {
    const env = resolveEntries(
      input.env,
      previous?._tag === "stdio" ? previous.env : {},
      "environment variable",
    )
    if ("error" in env) return env
    return {
      config: {
        _tag: "stdio",
        command: input.command.trim(),
        args: [...input.args],
        env: env.values,
      },
    }
  }
  const headers = resolveEntries(
    input.headers,
    previous !== undefined && previous._tag !== "stdio" ? previous.headers : {},
    "header",
  )
  if ("error" in headers) return headers
  return { config: { _tag: input._tag, url: input.url.trim(), headers: headers.values } }
}

export const parseMcpImport = (
  json: string,
): { readonly servers: ReadonlyArray<[string, McpConfig]> } | { readonly error: string } => {
  let document: unknown
  try {
    document = JSON.parse(json)
  } catch {
    return {
      error:
        "That is not valid JSON. Paste the configuration exactly as the server's docs give it.",
    }
  }
  if (!isRecord(document)) return { error: "The configuration must be a JSON object." }
  if (readMcpConfig(document) !== undefined) {
    return {
      error: 'Give the server a name: wrap it as { "my-server": { … } } and paste it again.',
    }
  }
  const map = isRecord(document["mcpServers"]) ? document["mcpServers"] : document
  const entries = Object.entries(map)
  if (entries.length === 0) return { error: "The configuration has no MCP servers." }
  const servers: Array<[string, McpConfig]> = []
  for (const [name, raw] of entries) {
    const problem = mcpServerNameProblem(name)
    if (problem !== undefined) return { error: `"${name}" is not a valid server name. ${problem}` }
    const config = readMcpConfig(raw)
    if (config === undefined) {
      return {
        error: `The server "${name}" needs a "command" (a local server) or a "url" with "type": "http" or "sse".`,
      }
    }
    servers.push([name, config])
  }
  return { servers }
}

type Env = Readonly<Record<string, string | undefined>>

// VS Code and Cursor write `${env:NAME}`.
const REFERENCE = /\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g

export const expandEnv = (value: string, env: Env) =>
  value.replace(
    REFERENCE,
    (whole, name: string, fallback: string | undefined) => env[name] ?? fallback ?? whole,
  )

const expandAll = (values: Readonly<Record<string, string>>, env: Env) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, expandEnv(value, env)]))

const unsetVariables = (config: McpConfig, env: Env): ReadonlyArray<string> => {
  const texts =
    config._tag === "stdio"
      ? [config.command, ...config.args, ...Object.values(config.env)]
      : [config.url, ...Object.values(config.headers)]
  const unset = texts.flatMap((text) =>
    [...text.matchAll(REFERENCE)].flatMap(([, name = "", fallback]) =>
      env[name] === undefined && fallback === undefined ? [name] : [],
    ),
  )
  return [...new Set(unset)]
}

/** Why no agent can get this server as it is set up now. */
export const mcpServerProblem = (name: string, config: McpConfig, env: Env): string | undefined => {
  const named = mcpServerNameProblem(name)
  if (named !== undefined) return `${named} Rename it.`
  const unset = unsetVariables(config, env)
  return unset.length === 0
    ? undefined
    : `${unset.join(" and ")} ${unset.length === 1 ? "is" : "are"} not set where Humanity runs.`
}

const problemOf = (name: string, config: McpConfig) => {
  const problem = mcpServerProblem(name, config, process.env)
  return problem === undefined ? {} : { problem }
}

export interface AgentMcpServers {
  readonly mcpServers: Readonly<Record<string, AgentMcpServer>>
  readonly skipped: ReadonlyArray<{ readonly name: string; readonly problem: string }>
}

/** What an agent gets of these servers, and which it does not. */
export const agentMcpServers = (
  servers: ReadonlyArray<readonly [string, McpConfig]>,
  env: Env,
): AgentMcpServers => {
  const found = servers.map(([name, config]) => ({
    name,
    config,
    problem: mcpServerProblem(name, config, env),
  }))
  return {
    mcpServers: Object.fromEntries(
      found.flatMap(({ name, config, problem }) =>
        problem === undefined ? [[name, toAgentMcpServer(config, env)]] : [],
      ),
    ),
    skipped: found.flatMap(({ name, problem }) =>
      problem === undefined ? [] : [{ name, problem }],
    ),
  }
}

export const toAgentMcpServer = (config: McpConfig, env: Env): AgentMcpServer =>
  config._tag === "stdio"
    ? {
        type: "stdio",
        command: expandEnv(config.command, env),
        args: config.args.map((arg) => expandEnv(arg, env)),
        env: expandAll(config.env, env),
      }
    : toRemoteMcpServer(config, env)

export const toRemoteMcpServer = (
  config: Extract<McpConfig, { readonly url: string }>,
  env: Env,
) => ({
  type: config._tag,
  url: expandEnv(config.url, env),
  headers: expandAll(config.headers, env),
})
