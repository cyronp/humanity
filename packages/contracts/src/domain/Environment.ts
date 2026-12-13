import { Schema } from "effect"

export const MAX_ENV_VARIABLES = 200

export const MAX_ENV_VALUE_LENGTH = 32_768

export const RESERVED_ENV_NAMES: ReadonlyArray<string> = [
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME",
  "KIRO_HOME",
  "GEMINI_HOME",
  "CLAUDE_AGENT_SDK_CLIENT_APP",
]

export const envNameProblem = (name: string): string | undefined => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
    return `“${name}” is not a variable name: use letters, digits and underscores, not starting with a digit.`
  const upper = name.toUpperCase()
  if (upper.startsWith("HUMANITY_") || upper.startsWith("AGY_"))
    return `${name} belongs to Humanity and cannot be set here.`
  if (RESERVED_ENV_NAMES.includes(upper))
    return `${name} chooses the agent's account, which Settings, under Providers, does.`
  return undefined
}

export const EnvVariable = Schema.Struct({
  name: Schema.String,
  value: Schema.String.check(Schema.isMaxLength(MAX_ENV_VALUE_LENGTH)),
})
export type EnvVariable = typeof EnvVariable.Type

export const ProjectEnvironment = Schema.Struct({
  variables: Schema.Array(EnvVariable).check(Schema.isMaxLength(MAX_ENV_VARIABLES)),
})
export type ProjectEnvironment = typeof ProjectEnvironment.Type

const unquote = (raw: string): string => {
  const value = raw.trim()
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value
      .slice(1, -1)
      .replace(/\\(["\\nrt])/g, (_match, char: string) =>
        char === "n" ? "\n" : char === "r" ? "\r" : char === "t" ? "\t" : char,
      )
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1)
  const comment = value.search(/\s#/)
  return comment === -1 ? value : value.slice(0, comment).trimEnd()
}

export const parseDotenv = (text: string): ReadonlyArray<EnvVariable> => {
  const variables = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === "" || trimmed.startsWith("#")) continue
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(trimmed)
    if (match === null) continue
    const [, name = "", raw = ""] = match
    variables.set(name, unquote(raw))
  }
  return [...variables].map(([name, value]) => ({ name, value }))
}

const quote = (value: string): string =>
  /^[A-Za-z0-9_./:@,+-]*$/.test(value)
    ? value
    : `"${value
        .replaceAll("\\", "\\\\")
        .replaceAll('"', '\\"')
        .replaceAll("\n", "\\n")
        .replaceAll("\r", "\\r")
        .replaceAll("\t", "\\t")}"`

export const formatDotenv = (variables: ReadonlyArray<EnvVariable>): string =>
  variables.map((variable) => `${variable.name}=${quote(variable.value)}\n`).join("")
