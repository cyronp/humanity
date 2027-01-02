import {
  type DiscoveredMcpServer,
  type DiscoveredMcpSource,
  MCP_VALUE_TO_ENTER,
  type McpTransport,
  secretsInLine,
} from "@humanity/contracts"
import { Effect, type FileSystem } from "effect"
import { join } from "node:path"
import { parse as parseToml } from "smol-toml"
import { isRecord } from "../unknown.ts"
import { claudeDir, type CliHomesShape, shortPath } from "./skillCatalog.ts"

// An empty fallback holds nothing; any other could be the secret itself.
const SAFE_REFERENCE = /^(?:(?:Bearer|Basic|Token) )?\$\{(?:env:)?[A-Za-z_][A-Za-z0-9_]*(?::-)?\}$/

const SECRET_NAME =
  /(?:^|[-_.])(?:api[-_]?key|key|token|secret|passw(?:or)?d|pat|auth|authorization|credentials?)$/i

const isSecret = (value: string) =>
  value !== "" && !SAFE_REFERENCE.test(value) && secretsInLine(value).length > 0

/** The arguments with each key taken out, and what those keys were for. */
const maskArgs = (args: ReadonlyArray<string>, valuesToEnter: Array<string>): Array<string> => {
  let asked: string | undefined
  return args.map((arg) => {
    const flag = asked
    asked = undefined
    const [, name, value] = /^(--?[A-Za-z][\w.-]*|[A-Za-z_]\w*)=(.*)$/s.exec(arg) ?? []
    if (name !== undefined && value !== undefined) {
      const holdsKey = SECRET_NAME.test(name) && value !== "" && !SAFE_REFERENCE.test(value)
      if (!holdsKey && !isSecret(value)) return arg
      valuesToEnter.push(name)
      return `${name}=${MCP_VALUE_TO_ENTER}`
    }
    if (arg.startsWith("-")) {
      if (SECRET_NAME.test(arg)) asked = arg
      return arg
    }
    if (SAFE_REFERENCE.test(arg)) return arg
    if (flag !== undefined) {
      valuesToEnter.push(flag)
      return MCP_VALUE_TO_ENTER
    }
    if (/^https?:\/\//i.test(arg)) return maskUrl(arg, valuesToEnter)
    // `--header "Authorization: Bearer …"`, as mcp-remote takes it.
    const header = /^([A-Za-z][\w-]*):\s*(.+)$/s.exec(arg)
    if (header?.[1] !== undefined && header[2] !== undefined) {
      if (SAFE_REFERENCE.test(header[2])) return arg
      if (SECRET_NAME.test(header[1]) || isSecret(header[2])) {
        valuesToEnter.push(header[1])
        return `${header[1]}: ${MCP_VALUE_TO_ENTER}`
      }
    }
    if (!isSecret(arg)) return arg
    valuesToEnter.push("an argument")
    return MCP_VALUE_TO_ENTER
  })
}

/** Long and with digits among its letters, as the tokens are that some services put in a path. */
const TOKEN_IN_PATH = /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9_-]{24,}$/

const maskUrl = (raw: string, valuesToEnter: Array<string>): string => {
  const [, origin = "", user, rest = ""] = /^(https?:\/\/)(?:([^/?#]*)@)?(.*)$/is.exec(raw) ?? []
  if (origin === "") return raw
  const [beforeQuery = "", ...queries] = rest.split("?")
  const path = beforeQuery
    .split("/")
    .map((part, index) => {
      if (index === 0 || !(TOKEN_IN_PATH.test(part) || isSecret(part))) return part
      valuesToEnter.push("the address")
      return MCP_VALUE_TO_ENTER
    })
    .join("/")
  const query = queries
    .join("?")
    .split("&")
    .map((pair) => {
      const at = pair.indexOf("=")
      const name = pair.slice(0, at)
      const value = pair.slice(at + 1)
      if (at < 1 || value === "" || SAFE_REFERENCE.test(value)) return pair
      if (!SECRET_NAME.test(name) && !isSecret(value)) return pair
      valuesToEnter.push(name)
      return `${name}=${MCP_VALUE_TO_ENTER}`
    })
    .join("&")
  if (user !== undefined) valuesToEnter.push("the address")
  return `${origin}${user === undefined ? "" : `${MCP_VALUE_TO_ENTER}@`}${path}${queries.length === 0 ? "" : `?${query}`}`
}

interface ParsedAgentServer {
  readonly name: string
  readonly transport: McpTransport
  readonly valuesToEnter: ReadonlyArray<string>
  readonly envValues?: Readonly<Record<string, string>>
  readonly headerValues?: Readonly<Record<string, string>>
  readonly project?: string
  readonly disabled?: boolean
}

const sanitizeMap = (
  raw: unknown,
  valuesToEnter: Array<string>,
): { readonly keys: Array<string>; readonly values: Record<string, string> } => {
  if (!isRecord(raw)) return { keys: [], values: {} }
  const keys: Array<string> = []
  const values: Record<string, string> = {}
  for (const [rawKey, rawValue] of Object.entries(raw)) {
    const key = rawKey.trim()
    if (key === "") continue
    const str =
      typeof rawValue === "string"
        ? rawValue
        : typeof rawValue === "number" || typeof rawValue === "boolean"
          ? String(rawValue)
          : undefined
    if (str === undefined) continue
    keys.push(key)
    if (str === "" || SAFE_REFERENCE.test(str)) {
      values[key] = str
    } else {
      valuesToEnter.push(key)
      values[key] = ""
    }
  }
  return { keys, values }
}

const parseRawServerEntry = (
  name: string,
  raw: unknown,
  project?: string,
): ParsedAgentServer | undefined => {
  if (!isRecord(raw)) return undefined
  const disabled = raw["disabled"] === true || raw["enabled"] === false ? true : undefined
  const type = typeof raw["type"] === "string" ? raw["type"].toLowerCase() : undefined
  const valuesToEnter: Array<string> = []

  if ((type === undefined || type === "stdio") && typeof raw["command"] === "string") {
    const command = raw["command"].trim()
    if (command === "") return undefined
    const args = maskArgs(
      Array.isArray(raw["args"])
        ? raw["args"].filter((arg): arg is string => typeof arg === "string")
        : [],
      valuesToEnter,
    )
    const env = sanitizeMap(raw["env"], valuesToEnter)
    return {
      name,
      transport: { _tag: "stdio", command, args, env: env.keys },
      valuesToEnter,
      envValues: env.values,
      ...(project === undefined ? {} : { project }),
      ...(disabled ? { disabled } : {}),
    }
  }

  const rawUrl =
    typeof raw["url"] === "string"
      ? raw["url"]
      : typeof raw["serverUrl"] === "string"
        ? raw["serverUrl"]
        : typeof raw["httpUrl"] === "string"
          ? raw["httpUrl"]
          : undefined
  // Claude Code's WebSocket servers are no HTTP ones, and Humanity has no way to reach them.
  if (type === "ws") return undefined
  if (rawUrl !== undefined && /^https?:\/\//i.test(rawUrl.trim())) {
    const tag: "http" | "sse" = type === "sse" ? "sse" : "http"
    const headers = sanitizeMap(raw["headers"], valuesToEnter)
    return {
      name,
      transport: { _tag: tag, url: maskUrl(rawUrl.trim(), valuesToEnter), headers: headers.keys },
      valuesToEnter,
      headerValues: headers.values,
      ...(project === undefined ? {} : { project }),
      ...(disabled ? { disabled } : {}),
    }
  }
  return undefined
}

const parseJsonObjectServers = (
  map: unknown,
  project?: string,
): ReadonlyArray<ParsedAgentServer> => {
  if (!isRecord(map)) return []
  const found: Array<ParsedAgentServer> = []
  for (const [name, raw] of Object.entries(map)) {
    const parsed = parseRawServerEntry(name, raw, project)
    if (parsed !== undefined) found.push(parsed)
  }
  return found
}

const COMMENT = /"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g
const LAST_COMMA = /"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g
const keepStrings = (match: string) => (match.startsWith('"') ? match : "")

/** VS Code, Cursor and Claude Code let their config files have comments and a last comma. */
const parseLooseJson = (text: string): unknown =>
  JSON.parse(
    text
      .replace(/^\uFEFF/, "")
      .replace(COMMENT, keepStrings)
      .replace(LAST_COMMA, keepStrings),
  )

export const parseAgentMcpJson = (text: string): ReadonlyArray<ParsedAgentServer> => {
  let doc: unknown
  try {
    doc = parseLooseJson(text)
  } catch {
    return []
  }
  if (!isRecord(doc)) return []
  const found: Array<ParsedAgentServer> = [
    ...parseJsonObjectServers(doc["mcpServers"]),
    ...parseJsonObjectServers(doc["servers"]),
  ]
  if (isRecord(doc["projects"])) {
    for (const [projectPath, projectEntry] of Object.entries(doc["projects"])) {
      if (!isRecord(projectEntry)) continue
      found.push(...parseJsonObjectServers(projectEntry["mcpServers"], projectPath))
    }
  }
  return found
}

const reference = (value: unknown, fallback = ""): string | undefined =>
  typeof value === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value.trim())
    ? `\${${value.trim()}${fallback}}`
    : undefined

// Codex starts a server without the variables that are not set, hence the empty fallback.
const OPTIONAL = ":-"

/** What Codex takes from its environment, written as the references Humanity reads. */
const codexReferences = (raw: Readonly<Record<string, unknown>>) => {
  const passed = (Array.isArray(raw["env_vars"]) ? raw["env_vars"] : []).flatMap(
    (item: unknown): Array<[string, string]> => {
      const name = isRecord(item) ? item["name"] : item
      const value = reference(name, OPTIONAL)
      return value === undefined ? [] : [[String(name).trim(), value]]
    },
  )
  const bearer = reference(raw["bearer_token_env_var"])
  const headers = isRecord(raw["env_http_headers"]) ? raw["env_http_headers"] : {}
  return {
    env: Object.fromEntries(passed),
    headers: {
      ...Object.fromEntries(
        Object.entries(headers).flatMap(([header, name]) => {
          const value = reference(name, OPTIONAL)
          return value === undefined ? [] : [[header, value]]
        }),
      ),
      ...(bearer === undefined ? {} : { Authorization: `Bearer ${bearer}` }),
    },
  }
}

const recordOf = (value: unknown) => (isRecord(value) ? value : {})

/** The `[mcp_servers.<name>]` tables of Codex's `config.toml`. */
export const parseCodexMcpToml = (text: string): ReadonlyArray<ParsedAgentServer> => {
  let document: unknown
  try {
    document = parseToml(text)
  } catch {
    return []
  }
  if (!isRecord(document) || !isRecord(document["mcp_servers"])) return []
  return Object.entries(document["mcp_servers"]).flatMap(([name, raw]) => {
    if (!isRecord(raw)) return []
    const taken = codexReferences(raw)
    const parsed = parseRawServerEntry(name, {
      ...raw,
      env: { ...taken.env, ...recordOf(raw["env"]) },
      headers: { ...taken.headers, ...recordOf(raw["http_headers"]) },
    })
    return parsed === undefined ? [] : [parsed]
  })
}

interface AgentConfigSource {
  readonly agent: string
  readonly path: string
  readonly parse: (text: string) => ReadonlyArray<ParsedAgentServer>
}

const homeOr = (configured: string | undefined, fallback: string): string => {
  const trimmed = configured?.trim()
  return trimmed !== undefined && trimmed !== "" ? trimmed : fallback
}

const appDataDir = ({ userHome, env }: CliHomesShape): string => {
  if (process.platform === "win32") {
    return homeOr(env["APPDATA"], join(userHome, "AppData", "Roaming"))
  }
  return process.platform === "darwin"
    ? join(userHome, "Library", "Application Support")
    : homeOr(env["XDG_CONFIG_HOME"], join(userHome, ".config"))
}

const agentConfigFiles = (homes: CliHomesShape): ReadonlyArray<AgentConfigSource> => {
  const { userHome, env } = homes
  const codexHome = homeOr(env["CODEX_HOME"], join(userHome, ".codex"))
  const geminiHome = homeOr(env["GEMINI_HOME"], join(userHome, ".gemini"))
  const kiroHome = homeOr(env["KIRO_HOME"], join(userHome, ".kiro"))
  const claudeHome = claudeDir(homes)

  return [
    { agent: "Claude Code", path: join(userHome, ".claude.json"), parse: parseAgentMcpJson },
    { agent: "Claude Code", path: join(claudeHome, "settings.json"), parse: parseAgentMcpJson },
    {
      agent: "Claude Desktop",
      path: join(appDataDir(homes), "Claude", "claude_desktop_config.json"),
      parse: parseAgentMcpJson,
    },
    { agent: "Codex", path: join(codexHome, "config.toml"), parse: parseCodexMcpToml },
    { agent: "Kiro", path: join(kiroHome, "settings", "mcp.json"), parse: parseAgentMcpJson },
    {
      agent: "Antigravity",
      path: join(geminiHome, "antigravity", "mcp_config.json"),
      parse: parseAgentMcpJson,
    },
    { agent: "Gemini CLI", path: join(geminiHome, "settings.json"), parse: parseAgentMcpJson },
    { agent: "Cursor", path: join(userHome, ".cursor", "mcp.json"), parse: parseAgentMcpJson },
    {
      agent: "VS Code",
      path: join(appDataDir(homes), "Code", "User", "mcp.json"),
      parse: parseAgentMcpJson,
    },
  ]
}

const dedupeKey = (server: ParsedAgentServer): string => {
  const { transport } = server
  const parts =
    transport._tag === "stdio"
      ? [server.name, transport._tag, transport.command, ...transport.args, ...transport.env]
      : [server.name, transport._tag, transport.url, ...transport.headers]
  return parts.map((part) => `${part.length}:${part}`).join("|")
}

export const discoverAgentMcpServers = (
  fs: FileSystem.FileSystem,
  homes: CliHomesShape,
): Effect.Effect<ReadonlyArray<DiscoveredMcpServer>> =>
  Effect.gen(function* () {
    const merged = new Map<
      string,
      {
        readonly server: ParsedAgentServer
        readonly sources: Array<DiscoveredMcpSource>
      }
    >()

    for (const config of agentConfigFiles(homes)) {
      const text = yield* fs
        .readFileString(config.path)
        .pipe(Effect.catch(() => Effect.succeed(undefined)))
      if (text === undefined) continue
      const parsed = config.parse(text)
      const displayFile = shortPath(config.path, homes.userHome)
      for (const entry of parsed) {
        const source: DiscoveredMcpSource = {
          agent: config.agent,
          file: displayFile,
          ...(entry.project === undefined
            ? {}
            : { project: shortPath(entry.project, homes.userHome) }),
          ...(entry.disabled ? { disabled: true } : {}),
        }
        const key = dedupeKey(entry)
        const existing = merged.get(key)
        if (existing === undefined) {
          merged.set(key, { server: entry, sources: [source] })
        } else if (
          !existing.sources.some(
            (candidate) => candidate.agent === source.agent && candidate.file === source.file,
          )
        ) {
          existing.sources.push(source)
        }
      }
    }

    return [...merged.values()].map(({ server, sources }): DiscoveredMcpServer => ({
      name: server.name,
      transport: server.transport,
      valuesToEnter: server.valuesToEnter,
      ...(server.envValues === undefined ? {} : { envValues: server.envValues }),
      ...(server.headerValues === undefined ? {} : { headerValues: server.headerValues }),
      sources,
    }))
  })
