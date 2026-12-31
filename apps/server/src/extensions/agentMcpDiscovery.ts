import type { DiscoveredMcpServer, DiscoveredMcpSource, McpTransport } from "@humanity/contracts"
import { Effect, type FileSystem } from "effect"
import { join } from "node:path"
import { isRecord } from "../unknown.ts"
import { claudeDir, type CliHomesShape, shortPath } from "./skillCatalog.ts"

const SAFE_REFERENCE = /^(?:(?:Bearer|Basic|Token) )?\$\{(?:env:)?[A-Za-z_][A-Za-z0-9_]*\}$/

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
    const args = Array.isArray(raw["args"])
      ? raw["args"].filter((arg): arg is string => typeof arg === "string")
      : []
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
  if (rawUrl !== undefined && /^https?:\/\//i.test(rawUrl.trim())) {
    const tag: "http" | "sse" = type === "sse" ? "sse" : "http"
    const headers = sanitizeMap(raw["headers"] ?? raw["http_headers"], valuesToEnter)
    return {
      name,
      transport: { _tag: tag, url: rawUrl.trim(), headers: headers.keys },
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

export const parseAgentMcpJson = (text: string): ReadonlyArray<ParsedAgentServer> => {
  let doc: unknown
  try {
    doc = JSON.parse(text.replace(/^\uFEFF/, ""))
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

const unquoteToml = (raw: string): string => {
  const trimmed = raw.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      return JSON.parse(trimmed) as string
    } catch {
      return trimmed.slice(1, -1)
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

const stripTomlComment = (line: string): string => {
  let inDouble = false
  let inSingle = false
  let escaped = false
  for (let index = 0; index < line.length; index++) {
    const ch = line[index]
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === "\\" && inDouble) {
      escaped = true
      continue
    }
    if (ch === '"' && !inSingle) inDouble = !inDouble
    else if (ch === "'" && !inDouble) inSingle = !inSingle
    else if (ch === "#" && !inDouble && !inSingle) return line.slice(0, index)
  }
  return line
}

const parseTomlStringArray = (raw: string): Array<string> => {
  const trimmed = raw.trim()
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return []
  const inner = trimmed.slice(1, -1).trim()
  if (inner === "") return []
  const out: Array<string> = []
  let current = ""
  let quote: '"' | "'" | null = null
  let escaped = false
  for (const ch of inner) {
    if (escaped) {
      current += ch
      escaped = false
      continue
    }
    if (ch === "\\" && quote === '"') {
      current += ch
      escaped = true
      continue
    }
    if (quote !== null) {
      current += ch
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
    } else if (ch === ",") {
      if (current.trim() !== "") out.push(unquoteToml(current))
      current = ""
    } else {
      current += ch
    }
  }
  if (current.trim() !== "") out.push(unquoteToml(current))
  return out
}

const parseTomlInlineTable = (raw: string): Record<string, string> => {
  const trimmed = raw.trim()
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return {}
  const inner = trimmed.slice(1, -1).trim()
  if (inner === "") return {}
  const out: Record<string, string> = {}
  const parts: Array<string> = []
  let current = ""
  let quote: '"' | "'" | null = null
  let escaped = false
  for (const ch of inner) {
    if (escaped) {
      current += ch
      escaped = false
      continue
    }
    if (ch === "\\" && quote === '"') {
      current += ch
      escaped = true
      continue
    }
    if (quote !== null) {
      current += ch
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
    } else if (ch === ",") {
      parts.push(current)
      current = ""
    } else {
      current += ch
    }
  }
  if (current.trim() !== "") parts.push(current)
  for (const part of parts) {
    const eq = part.indexOf("=")
    if (eq === -1) continue
    const k = unquoteToml(part.slice(0, eq))
    const v = unquoteToml(part.slice(eq + 1))
    if (k !== "") out[k] = v
  }
  return out
}

const splitTomlSectionPath = (header: string): Array<string> => {
  const parts: Array<string> = []
  let current = ""
  let quote: '"' | "'" | null = null
  for (const ch of header) {
    if (quote !== null) {
      if (ch === quote) quote = null
      else current += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === ".") {
      parts.push(current.trim())
      current = ""
    } else {
      current += ch
    }
  }
  if (current.trim() !== "") parts.push(current.trim())
  return parts
}

/** Parses `[mcp_servers.<name>]` sections from Codex's `~/.codex/config.toml`. */
export const parseCodexMcpToml = (text: string): ReadonlyArray<ParsedAgentServer> => {
  const records = new Map<string, Record<string, unknown>>()
  let currentServer: string | undefined
  let currentSub: "env" | "http_headers" | undefined

  const getServer = (name: string): Record<string, unknown> => {
    let record = records.get(name)
    if (record === undefined) {
      record = {}
      records.set(name, record)
    }
    return record
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = stripTomlComment(rawLine).trim()
    if (line === "") continue
    if (line.startsWith("[") && line.endsWith("]") && !line.startsWith("[[")) {
      const segments = splitTomlSectionPath(line.slice(1, -1).trim())
      if (segments[0] === "mcp_servers" && segments[1] !== undefined && segments[1] !== "") {
        currentServer = segments[1]
        const sub = segments[2]
        currentSub = sub === "env" || sub === "http_headers" ? sub : undefined
        getServer(currentServer)
      } else {
        currentServer = undefined
        currentSub = undefined
      }
      continue
    }
    if (currentServer === undefined) continue
    const eq = line.indexOf("=")
    if (eq === -1) continue
    const key = unquoteToml(line.slice(0, eq))
    const rawVal = line.slice(eq + 1).trim()
    if (key === "") continue
    const record = getServer(currentServer)

    if (currentSub !== undefined) {
      const existing = isRecord(record[currentSub])
        ? (record[currentSub] as Record<string, string>)
        : {}
      existing[key] = unquoteToml(rawVal)
      record[currentSub] = existing
      continue
    }

    if (key === "args") {
      record["args"] = parseTomlStringArray(rawVal)
    } else if (key === "env" || key === "http_headers") {
      record[key] = parseTomlInlineTable(rawVal)
    } else if (key === "enabled" || key === "disabled") {
      record[key] = rawVal === "true"
    } else {
      record[key] = unquoteToml(rawVal)
    }
  }

  const found: Array<ParsedAgentServer> = []
  for (const [name, raw] of records.entries()) {
    const parsed = parseRawServerEntry(name, raw)
    if (parsed !== undefined) found.push(parsed)
  }
  return found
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

const claudeDesktopConfigPath = (homes: CliHomesShape): string => {
  if (process.platform === "win32") {
    const appData = homeOr(homes.env["APPDATA"], join(homes.userHome, "AppData", "Roaming"))
    return join(appData, "Claude", "claude_desktop_config.json")
  }
  if (process.platform === "darwin") {
    return join(
      homes.userHome,
      "Library",
      "Application Support",
      "Claude",
      "claude_desktop_config.json",
    )
  }
  return join(homes.userHome, ".config", "Claude", "claude_desktop_config.json")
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
    { agent: "Claude Desktop", path: claudeDesktopConfigPath(homes), parse: parseAgentMcpJson },
    { agent: "Codex", path: join(codexHome, "config.toml"), parse: parseCodexMcpToml },
    { agent: "Kiro", path: join(kiroHome, "settings", "mcp.json"), parse: parseAgentMcpJson },
    {
      agent: "Antigravity",
      path: join(geminiHome, "antigravity", "mcp_config.json"),
      parse: parseAgentMcpJson,
    },
    { agent: "Gemini CLI", path: join(geminiHome, "settings.json"), parse: parseAgentMcpJson },
    { agent: "Cursor", path: join(userHome, ".cursor", "mcp.json"), parse: parseAgentMcpJson },
    { agent: "VS Code", path: join(userHome, ".vscode", "mcp.json"), parse: parseAgentMcpJson },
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

    return [...merged.values()].map(
      ({ server, sources }): DiscoveredMcpServer => ({
        name: server.name,
        transport: server.transport,
        valuesToEnter: server.valuesToEnter,
        ...(server.envValues === undefined ? {} : { envValues: server.envValues }),
        ...(server.headerValues === undefined ? {} : { headerValues: server.headerValues }),
        sources,
      }),
    )
  })
