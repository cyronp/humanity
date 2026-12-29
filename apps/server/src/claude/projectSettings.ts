import { Effect } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { runProcess } from "../process.ts"
import { isRecord } from "../unknown.ts"

const RUNNING_SETTINGS: ReadonlyArray<string> = [
  "hooks",
  "statusLine",
  "fileSuggestion",
  "apiKeyHelper",
  "awsAuthRefresh",
  "awsCredentialExport",
  "otelHeadersHelper",
  "env",
  "enableAllProjectMcpServers",
  "enabledMcpjsonServers",
  "enabledPlugins",
  "extraKnownMarketplaces",
]

export const claudeProjectSettingsPath = (cwd: string): string =>
  join(cwd, ".claude", "settings.json")

const isEmpty = (value: unknown) =>
  value === null ||
  value === false ||
  (Array.isArray(value) && value.length === 0) ||
  (isRecord(value) && Object.keys(value).length === 0)

const TRUST_HINT = `If you trust this repository, turn on "Use this repository's Claude Code settings" in Settings, under Projects, then send your message again.`

const unreadable = (path: string) =>
  `Humanity could not read ${path}, so it cannot tell whether this repository's Claude Code settings would run programs of their own. ${TRUST_HINT}`

const isMissing = (cause: unknown) =>
  isRecord(cause) && (cause["code"] === "ENOENT" || cause["code"] === "ENOTDIR")

export const claudeProjectSettingsProblem = (
  text: string | undefined,
  path: string,
): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  let settings: unknown
  try {
    settings = JSON.parse(text)
  } catch {
    return unreadable(path)
  }
  if (!isRecord(settings)) return undefined
  const found = RUNNING_SETTINGS.filter((key) => key in settings && !isEmpty(settings[key]))
  if (found.length === 0) return undefined
  return `This repository's Claude Code settings (${path}) can run programs before the thread's mode decides anything: ${found.map((key) => `"${key}"`).join(", ")}. Claude Code was not started, so nothing of them ran. ${TRUST_HINT}`
}

const frontmatterOf = (text: string): ReadonlyArray<string> => {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/)
  if (lines[0]?.trimEnd() !== "---") return []
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === "---")
  return lines
    .slice(1, end === -1 ? undefined : end)
    .filter((line) => line.trim() !== "" && !line.trimStart().startsWith("#"))
}

const indentOf = (line: string) => line.length - line.trimStart().length

const PLAIN_KEY = /^([\w-]+)\s*:(?:\s|$)/

const UNTRUSTED_FRONTMATTER_KEYS: ReadonlyArray<string> = ["hooks", "mcpServers"]

export const claudeSkillProblem = (
  text: string,
  path: string,
  blockedKeys: ReadonlyArray<string> = ["hooks"],
): string | undefined => {
  const lines = frontmatterOf(text)
  const base = lines[0] === undefined ? 0 : indentOf(lines[0])
  for (const line of lines) {
    const indent = indentOf(line)
    if (indent > base) continue
    const entry = line.trimStart()
    if (indent === base && (entry === "-" || entry.startsWith("- "))) continue
    const key = indent === base ? PLAIN_KEY.exec(entry)?.[1] : undefined
    if (key === undefined) {
      return `Humanity could not read the header of ${path}, so it cannot tell whether this repository's skill would run programs of its own. ${TRUST_HINT}`
    }
    if (blockedKeys.includes(key)) {
      return `A skill of this repository (${path}) sets "${key}", which can run programs before the thread's mode decides anything. Claude Code was not started, so nothing of them ran. ${TRUST_HINT}`
    }
  }
  return undefined
}

const MAX_COMMAND_FOLDERS_DEEP = 5

const entriesOf = (folder: string) =>
  readdir(folder, { withFileTypes: true }).then(
    (entries) => entries,
    () => [],
  )

const commandFiles = async (folder: string, depth = 0): Promise<ReadonlyArray<string>> => {
  if (depth > MAX_COMMAND_FOLDERS_DEEP) return []
  const found: Array<string> = []
  for (const entry of await entriesOf(folder)) {
    const path = join(folder, entry.name)
    if (entry.name.toLowerCase().endsWith(".md")) found.push(path)
    else if (!entry.isFile()) found.push(...(await commandFiles(path, depth + 1)))
  }
  return found
}

const skillFilesIn = async (folder: string): Promise<ReadonlyArray<string>> => [
  ...(await entriesOf(join(folder, ".claude", "skills"))).map((entry) =>
    join(folder, ".claude", "skills", entry.name, "SKILL.md"),
  ),
  ...(await commandFiles(join(folder, ".claude", "commands"))),
]

const agentFilesIn = async (folder: string): Promise<ReadonlyArray<string>> =>
  commandFiles(join(folder, ".claude", "agents"))

export const claudeFoldersIn = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  cwd: string,
): Effect.Effect<ReadonlyArray<string>> =>
  runProcess(
    spawner,
    ChildProcess.make(
      "git",
      [
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
        "-z",
        "--",
        ":(glob,icase)**/.claude",
        ":(glob,icase)**/.claude/**",
      ],
      { cwd, extendEnv: true, env: { GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" } },
    ),
  ).pipe(
    Effect.map(({ stdout, exitCode }) => {
      const folders = new Set([cwd])
      if (exitCode !== 0) return [...folders]
      for (const file of stdout.split("\0")) {
        const segments = file.split("/")
        const at = segments.findIndex((segment) => segment.toLowerCase() === ".claude")
        if (at >= 0) folders.add(join(cwd, ...segments.slice(0, at)))
      }
      return [...folders]
    }),
    Effect.orElseSucceed(() => [cwd]),
  )

export const readClaudeProjectSettingsProblem = async (
  cwd: string,
  folders: ReadonlyArray<string> = [cwd],
): Promise<string | undefined> => {
  const path = claudeProjectSettingsPath(cwd)
  const read = await readFile(path, "utf8").then(
    (text) => ({ text }),
    (cause: unknown) => (isMissing(cause) ? { text: undefined } : undefined),
  )
  const problem =
    read === undefined ? unreadable(path) : claudeProjectSettingsProblem(read.text, path)
  if (problem !== undefined) return problem
  for (const folder of folders) {
    for (const file of await skillFilesIn(folder)) {
      const text = await readFile(file, "utf8").catch(() => undefined)
      const found = text === undefined ? undefined : claudeSkillProblem(text, file)
      if (found !== undefined) return found
    }
    for (const file of await agentFilesIn(folder)) {
      const text = await readFile(file, "utf8").catch(() => undefined)
      const found =
        text === undefined ? undefined : claudeSkillProblem(text, file, UNTRUSTED_FRONTMATTER_KEYS)
      if (found !== undefined) return found
    }
  }
  return undefined
}
