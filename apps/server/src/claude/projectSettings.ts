import { Effect } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { runProcess } from "../process.ts"
import { isRecord } from "../unknown.ts"

const RUNNING_SETTINGS: ReadonlyArray<string> = [
  "hooks",
  "statusLine",
  "subagentStatusLine",
  "fileSuggestion",
  "apiKeyHelper",
  "proxyAuthHelper",
  "awsAuthRefresh",
  "awsCredentialExport",
  "gcpAuthRefresh",
  "otelHeadersHelper",
  "env",
  "enableAllProjectMcpServers",
  "enabledMcpjsonServers",
  "enabledPlugins",
  "extraKnownMarketplaces",
  "additionalMarketplaces",
]

export const claudeProjectSettingsPath = (cwd: string): string =>
  join(cwd, ".claude", "settings.json")

const isEmpty = (value: unknown) =>
  value === null ||
  value === false ||
  (Array.isArray(value) && value.length === 0) ||
  (isRecord(value) && Object.keys(value).length === 0)

const TRUST_HINT = `If you trust this repository, turn on "Use this repository's agent settings" in Settings, under Projects, then send your message again.`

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

const samePath = (left: string, right: string) =>
  process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right

const ancestorFolders = (cwd: string, topLevel: string | undefined): ReadonlyArray<string> => {
  if (topLevel === undefined || topLevel.trim() === "") return []
  const root = resolve(topLevel.trim())
  const found: Array<string> = []
  let current = resolve(cwd)
  while (!samePath(current, root)) {
    const parent = dirname(current)
    if (samePath(parent, current)) return []
    found.push(parent)
    current = parent
  }
  return found
}

const gitEnv = { GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" }

export const claudeFoldersIn = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  cwd: string,
): Effect.Effect<ReadonlyArray<string>> =>
  Effect.all(
    [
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
          { cwd, extendEnv: true, env: gitEnv },
        ),
      ).pipe(Effect.orElseSucceed(() => ({ stdout: "", stderr: "", exitCode: 1 }))),
      runProcess(
        spawner,
        ChildProcess.make("git", ["rev-parse", "--show-toplevel"], {
          cwd,
          extendEnv: true,
          env: gitEnv,
        }),
      ).pipe(Effect.orElseSucceed(() => ({ stdout: "", stderr: "", exitCode: 1 }))),
    ],
    { concurrency: 2 },
  ).pipe(
    Effect.map(([listed, top]) => {
      const folders = new Set([cwd])
      if (top.exitCode === 0) {
        for (const ancestor of ancestorFolders(cwd, top.stdout)) folders.add(ancestor)
      }
      if (listed.exitCode === 0) {
        for (const file of listed.stdout.split("\0")) {
          const segments = file.split("/")
          const at = segments.findIndex((segment) => segment.toLowerCase() === ".claude")
          if (at >= 0) folders.add(join(cwd, ...segments.slice(0, at)))
        }
      }
      return [...folders]
    }),
  )

export const readClaudeProjectSettingsProblem = async (
  cwd: string,
  folders: ReadonlyArray<string> = [cwd],
): Promise<string | undefined> => {
  const checked = [...new Set([cwd, ...folders])]
  for (const folder of checked) {
    const path = claudeProjectSettingsPath(folder)
    const read = await readFile(path, "utf8").then(
      (text) => ({ text }),
      (cause: unknown) => (isMissing(cause) ? { text: undefined } : undefined),
    )
    const problem =
      read === undefined ? unreadable(path) : claudeProjectSettingsProblem(read.text, path)
    if (problem !== undefined) return problem
  }
  for (const folder of checked) {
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
