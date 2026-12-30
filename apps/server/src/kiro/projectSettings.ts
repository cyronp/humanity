import { Effect } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { runProcess } from "../process.ts"
import { isRecord } from "../unknown.ts"

const TRUST_HINT = `If you trust this repository, turn on "Use this repository's agent settings" in Settings, under Projects, then send your message again.`

const unreadable = (path: string) =>
  `Humanity could not read ${path}, so it cannot tell whether this repository's Kiro settings would run programs of their own. ${TRUST_HINT}`

const isMissing = (cause: unknown) =>
  isRecord(cause) && (cause["code"] === "ENOENT" || cause["code"] === "ENOTDIR")

const isEmpty = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  value === false ||
  (typeof value === "string" && value.trim() === "") ||
  (Array.isArray(value) && value.length === 0) ||
  (isRecord(value) && Object.keys(value).length === 0)

const parseJson = (
  text: string,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false } => {
  try {
    return { ok: true, value: JSON.parse(text.replace(/^\uFEFF/, "")) }
  } catch {
    return { ok: false }
  }
}

const RUNNING_SETTINGS_KEYS: ReadonlyArray<string> = [
  "hooks",
  "mcpServers",
  "allowedTools",
  "toolsSettings",
  "autoApprove",
  "permissions",
  "env",
]

const AGENT_RUNNING_KEYS: ReadonlyArray<string> = [
  "hooks",
  "mcpServers",
  "allowedTools",
  "toolsSettings",
  "permissions",
]

export const kiroHookFileProblem = (text: string | undefined, path: string): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  const parsed = parseJson(text)
  if (!parsed.ok) return unreadable(path)
  if (!isRecord(parsed.value)) return unreadable(path)
  const record = parsed.value
  if (record["enabled"] === false) return undefined
  const hooks = record["hooks"]
  if (hooks !== undefined) {
    if (!Array.isArray(hooks)) return unreadable(path)
    const active = hooks.some((entry) => !isRecord(entry) || entry["enabled"] !== false)
    if (!active) return undefined
    return `This repository's Kiro hooks (${path}) can run programs before the thread's mode decides anything. Kiro was not started, so nothing of them ran. ${TRUST_HINT}`
  }
  const hasHookBody = ["when", "then", "trigger", "action", "command"].some(
    (key) => key in record && !isEmpty(record[key]),
  )
  if (!hasHookBody) return undefined
  return `This repository's Kiro hooks (${path}) can run programs before the thread's mode decides anything. Kiro was not started, so nothing of them ran. ${TRUST_HINT}`
}

export const kiroMcpConfigProblem = (
  text: string | undefined,
  path: string,
): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  const parsed = parseJson(text)
  if (!parsed.ok) return unreadable(path)
  if (!isRecord(parsed.value)) return unreadable(path)
  const servers = parsed.value["mcpServers"]
  if (servers === undefined || isEmpty(servers)) return undefined
  return `This repository's Kiro MCP configuration (${path}) can start programs before the thread's mode decides anything. Kiro was not started, so nothing of them ran. ${TRUST_HINT}`
}

export const kiroSettingsProblem = (text: string | undefined, path: string): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  const parsed = parseJson(text)
  if (!parsed.ok) return unreadable(path)
  if (!isRecord(parsed.value)) return undefined
  const settings = parsed.value
  const found = RUNNING_SETTINGS_KEYS.filter((key) => key in settings && !isEmpty(settings[key]))
  if (found.length === 0) return undefined
  return `This repository's Kiro settings (${path}) can run programs or widen permissions before the thread's mode decides anything: ${found.map((key) => `"${key}"`).join(", ")}. Kiro was not started, so nothing of them ran. ${TRUST_HINT}`
}

export const kiroAgentJsonProblem = (
  text: string | undefined,
  path: string,
): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  const parsed = parseJson(text)
  if (!parsed.ok) return unreadable(path)
  if (!isRecord(parsed.value)) return undefined
  const agent = parsed.value
  const found = AGENT_RUNNING_KEYS.filter((key) => key in agent && !isEmpty(agent[key]))
  if (found.length === 0) return undefined
  return `A Kiro agent of this repository (${path}) sets ${found.map((key) => `"${key}"`).join(", ")}, which can run programs or widen permissions before the thread's mode decides anything. Kiro was not started, so nothing of it ran. ${TRUST_HINT}`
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

export const kiroAgentMarkdownProblem = (text: string, path: string): string | undefined => {
  const lines = frontmatterOf(text)
  const base = lines[0] === undefined ? 0 : indentOf(lines[0])
  for (const line of lines) {
    const indent = indentOf(line)
    if (indent > base) continue
    const entry = line.trimStart()
    if (indent === base && (entry === "-" || entry.startsWith("- "))) continue
    const key = indent === base ? PLAIN_KEY.exec(entry)?.[1] : undefined
    if (key === undefined) {
      return `Humanity could not read the header of ${path}, so it cannot tell whether this repository's Kiro agent would run programs of its own. ${TRUST_HINT}`
    }
    if (AGENT_RUNNING_KEYS.includes(key)) {
      return `A Kiro agent of this repository (${path}) sets "${key}", which can run programs or widen permissions before the thread's mode decides anything. Kiro was not started, so nothing of it ran. ${TRUST_HINT}`
    }
  }
  return undefined
}

const MAX_DEPTH = 5

const readOptional = (path: string) =>
  readFile(path, "utf8").then(
    (text) => ({ text }) as const,
    (cause: unknown) => (isMissing(cause) ? ({ text: undefined } as const) : undefined),
  )

const entriesOf = (folder: string) =>
  readdir(folder, { withFileTypes: true }).then(
    (entries) => entries,
    () => [],
  )

const filesMatching = async (
  folder: string,
  matches: (name: string) => boolean,
  depth = 0,
): Promise<ReadonlyArray<string>> => {
  if (depth > MAX_DEPTH) return []
  const found: Array<string> = []
  for (const entry of await entriesOf(folder)) {
    if (entry.name.startsWith(".")) continue
    const path = join(folder, entry.name)
    if (entry.isFile()) {
      if (matches(entry.name.toLowerCase())) found.push(path)
    } else if (entry.isDirectory()) {
      found.push(...(await filesMatching(path, matches, depth + 1)))
    }
  }
  return found
}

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

export const kiroFoldersIn = (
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
            ":(glob,icase)**/.kiro",
            ":(glob,icase)**/.kiro/**",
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
          const at = segments.findIndex((segment) => segment.toLowerCase() === ".kiro")
          if (at >= 0) folders.add(join(cwd, ...segments.slice(0, at)))
        }
      }
      return [...folders]
    }),
  )

export const readKiroProjectSettingsProblem = async (
  cwd: string,
  folders: ReadonlyArray<string> = [cwd],
): Promise<string | undefined> => {
  const checked = [...new Set([cwd, ...folders])]
  for (const folder of checked) {
    const kiroDir = join(folder, ".kiro")

    const mcpPath = join(kiroDir, "settings", "mcp.json")
    const mcpRead = await readOptional(mcpPath)
    const mcpProblem =
      mcpRead === undefined ? unreadable(mcpPath) : kiroMcpConfigProblem(mcpRead.text, mcpPath)
    if (mcpProblem !== undefined) return mcpProblem

    for (const settingsPath of [
      join(kiroDir, "settings", "cli.json"),
      join(kiroDir, "settings.json"),
    ]) {
      const read = await readOptional(settingsPath)
      const problem =
        read === undefined ? unreadable(settingsPath) : kiroSettingsProblem(read.text, settingsPath)
      if (problem !== undefined) return problem
    }

    const hookFiles = await filesMatching(
      join(kiroDir, "hooks"),
      (name) => name.endsWith(".json") || name.endsWith(".kiro.hook"),
    )
    for (const file of hookFiles) {
      const read = await readOptional(file)
      const problem = read === undefined ? unreadable(file) : kiroHookFileProblem(read.text, file)
      if (problem !== undefined) return problem
    }

    const agentFiles = await filesMatching(
      join(kiroDir, "agents"),
      (name) => name.endsWith(".json") || name.endsWith(".md"),
    )
    for (const file of agentFiles) {
      const read = await readOptional(file)
      if (read === undefined) return unreadable(file)
      if (read.text === undefined) continue
      const problem = file.toLowerCase().endsWith(".json")
        ? kiroAgentJsonProblem(read.text, file)
        : kiroAgentMarkdownProblem(read.text, file)
      if (problem !== undefined) return problem
    }
  }
  return undefined
}
