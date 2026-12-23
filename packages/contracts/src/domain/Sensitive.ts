import { Schema } from "effect"
import { trimTrailing, windowsPath } from "../text.ts"
import { isCommandTool, PATCH_TOOL } from "./Policy.ts"

export const MAX_SENSITIVE_PATTERNS = 100

export const MAX_SENSITIVE_PATTERN_LENGTH = 200

export const DEFAULT_SENSITIVE_PATHS: ReadonlyArray<string> = [
  ".env",
  ".env.*",
  "!.env.example",
  "!.env.sample",
  "!.env.template",
  "*.pem",
  "*.key",
  "*.p12",
  "*.pfx",
  "id_rsa",
  "id_ecdsa",
  "id_ed25519",
  ".npmrc",
  ".netrc",
  ".pypirc",
  "credentials.json",
  "secrets/",
]

export const SensitivePattern = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(MAX_SENSITIVE_PATTERN_LENGTH),
)

export const SensitivePaths = Schema.Array(SensitivePattern).check(
  Schema.isMaxLength(MAX_SENSITIVE_PATTERNS),
)

const escapeRegExp = (text: string) => text.replace(/[.+^${}()|[\]\\]/g, "\\$&")

const globSource = (glob: string): string => {
  let source = ""
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index] as string
    if (char === "*") {
      if (glob[index + 1] === "*") {
        const slash = glob[index + 2] === "/"
        source += slash ? "(?:.*/)?" : ".*"
        index += slash ? 2 : 1
      } else {
        source += "[^/]*"
      }
    } else if (char === "?") {
      source += "[^/]"
    } else {
      source += escapeRegExp(char)
    }
  }
  return source
}

interface CompiledPattern {
  readonly negated: boolean
  readonly test: (path: string) => boolean
}

const compile = (raw: string): CompiledPattern | undefined => {
  let pattern = raw.trim().replace(/\\/g, "/")
  if (pattern === "" || pattern.startsWith("#")) return undefined
  const negated = pattern.startsWith("!")
  if (negated) pattern = pattern.slice(1)
  const directoryOnly = pattern.endsWith("/")
  pattern = trimTrailing(pattern, "/")
  if (pattern === "") return undefined
  const anchored = pattern.includes("/")
  pattern = pattern.replace(/^\/+/, "")
  const regex = new RegExp(`^${globSource(pattern)}$`, "i")
  const test = (path: string): boolean => {
    const segments = path.split("/").filter((segment) => segment !== "")
    const last = directoryOnly && !path.endsWith("/") ? segments.length - 1 : segments.length
    if (!anchored) {
      for (let index = 0; index < last; index++) {
        if (regex.test(segments[index] as string)) return true
      }
      return false
    }
    for (let end = 1; end <= last; end++) {
      if (regex.test(segments.slice(0, end).join("/"))) return true
    }
    return false
  }
  return { negated, test }
}

export const sensitiveMatcher = (patterns: ReadonlyArray<string>): ((path: string) => boolean) => {
  const compiled = patterns.flatMap((pattern) => {
    const each = compile(pattern)
    return each === undefined ? [] : [each]
  })
  const matches = (path: string) => {
    let matched = false
    for (const pattern of compiled) {
      if (pattern.test(path)) matched = !pattern.negated
    }
    return matched
  }
  return (path) => {
    const normalized = path.replace(/\\/g, "/")
    return matches(normalized) || matches(windowsPath(normalized))
  }
}

const normalizeFolder = (folder: string) => trimTrailing(folder.replace(/\\/g, "/"), "/")

const isAbsolutePath = (path: string) => path.startsWith("/") || /^[A-Za-z]:\//.test(path)

export const relativeToFolder = (path: string, folder: string): string => {
  const normalized = path.replace(/\\/g, "/")
  if (!isAbsolutePath(normalized)) return normalized.replace(/^(\.\/)+/, "")
  const root = normalizeFolder(folder)
  const windows = /^[A-Za-z]:\//.test(root)
  const same = (a: string, b: string) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b)
  if (same(normalized, root)) return ""
  const prefix = `${root}/`
  if (same(normalized.slice(0, prefix.length), prefix)) return normalized.slice(prefix.length)
  return normalized
}

const PATH_FIELDS = ["file_path", "notebook_path", "path"] as const

const SEARCH_TOOLS: ReadonlyArray<string> = ["Grep", "Glob"]

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const commandTokens = (command: string): ReadonlyArray<string> =>
  command
    .split(/[\s'"`;|&<>()=,]+/)
    .map((token) => token.trim())
    .filter((token) => token !== "" && !token.startsWith("-"))

const namedPaths = (toolName: string, input: unknown): ReadonlyArray<string> => {
  const record = asRecord(input)
  if (isCommandTool(toolName)) {
    const command = record["command"]
    return typeof command === "string" ? commandTokens(command) : []
  }
  if (toolName === PATCH_TOOL) {
    const changes = record["changes"]
    if (!Array.isArray(changes)) return []
    return changes.flatMap((change: unknown) => {
      const file = asRecord(change)
      return [file["path"], file["movePath"]].filter(
        (path): path is string => typeof path === "string",
      )
    })
  }
  return PATH_FIELDS.flatMap((field) => {
    const value = record[field]
    return typeof value === "string" ? [value] : []
  })
}

export const sensitivePathNamed = (
  patterns: ReadonlyArray<string>,
  toolName: string,
  input: unknown,
  folder: string,
): string | undefined => {
  if (patterns.length === 0) return undefined
  const matches = sensitiveMatcher(patterns)
  const searches = SEARCH_TOOLS.includes(toolName)
  for (const raw of namedPaths(toolName, input)) {
    const path = relativeToFolder(raw, folder)
    if (path === "") continue
    if (matches(path)) return path
    if (searches && !path.endsWith("/") && matches(`${path}/`)) return path
  }
  return undefined
}
