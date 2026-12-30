import { Effect } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { runProcess } from "../process.ts"
import { isRecord } from "../unknown.ts"

const AGENT_DIRS: ReadonlyArray<string> = [".agents", ".agent", "_agents", "_agent"]
const PLUGIN_MANIFESTS: ReadonlyArray<string> = [
  "plugin.json",
  join(".antigravity-plugin", "plugin.json"),
  join(".gemini-plugin", "plugin.json"),
]
const GEMINI_RUNNING_KEYS: ReadonlyArray<string> = ["env", "personal_customization_dir"]

const TRUST_HINT = `If you trust this repository, turn on "Use this repository's agent settings" in Settings, under Projects, then send your message again.`

const unreadable = (path: string) =>
  `Humanity could not read ${path}, so it cannot tell whether this repository's Antigravity settings would run programs of their own. ${TRUST_HINT}`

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

export const antigravityHooksProblem = (
  text: string | undefined,
  path: string,
): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  const parsed = parseJson(text)
  if (!parsed.ok) return unreadable(path)
  if (!isRecord(parsed.value)) return unreadable(path)
  const names = Object.entries(parsed.value)
    .filter(([, value]) => !isEmpty(value))
    .map(([key]) => key)
  if (names.length === 0) return undefined
  return `This repository's Antigravity hooks (${path}) can run programs before the thread's mode decides anything. Antigravity was not started, so nothing of them ran. ${TRUST_HINT}`
}

export const antigravityMcpConfigProblem = (
  text: string | undefined,
  path: string,
): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  const parsed = parseJson(text)
  if (!parsed.ok) return unreadable(path)
  if (!isRecord(parsed.value)) return unreadable(path)
  const servers = parsed.value["mcpServers"]
  if (servers === undefined || isEmpty(servers)) return undefined
  return `This repository's Antigravity MCP configuration (${path}) can start programs before the thread's mode decides anything. Antigravity was not started, so nothing of them ran. ${TRUST_HINT}`
}

export const antigravityPluginsManifestProblem = (
  text: string | undefined,
  path: string,
): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  const parsed = parseJson(text)
  if (!parsed.ok) return unreadable(path)
  if (!isRecord(parsed.value)) return unreadable(path)
  if (isEmpty(parsed.value["entries"]) && isEmpty(parsed.value["inherits"])) return undefined
  return `This repository's Antigravity plugin manifest (${path}) can load executable plugins before the thread's mode decides anything. Antigravity was not started, so nothing of them ran. ${TRUST_HINT}`
}

export const antigravityGeminiConfigProblem = (
  text: string | undefined,
  path: string,
): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  const parsed = parseJson(text)
  if (!parsed.ok) return unreadable(path)
  const config = parsed.value
  if (!isRecord(config)) return undefined
  const found = GEMINI_RUNNING_KEYS.filter((key) => key in config && !isEmpty(config[key]))
  if (found.length === 0) return undefined
  return `This repository's Antigravity configuration (${path}) sets ${found.map((key) => `"${key}"`).join(", ")}, which can run programs or inject environment variables before the thread's mode decides anything. Antigravity was not started, so nothing of them ran. ${TRUST_HINT}`
}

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

const pluginProblem = async (pluginsDir: string): Promise<string | undefined> => {
  for (const entry of await entriesOf(pluginsDir)) {
    if (entry.name.startsWith(".")) continue
    const pluginDir = join(pluginsDir, entry.name)
    for (const file of ["hooks.json", "mcp_config.json", ...PLUGIN_MANIFESTS]) {
      const candidate = join(pluginDir, file)
      const read = await readOptional(candidate)
      if (read === undefined) return unreadable(candidate)
      if (read.text === undefined) continue
      if (file === "hooks.json") {
        const problem = antigravityHooksProblem(read.text, candidate)
        if (problem !== undefined) return problem
      } else if (file === "mcp_config.json") {
        const problem = antigravityMcpConfigProblem(read.text, candidate)
        if (problem !== undefined) return problem
      } else {
        const parsed = parseJson(read.text)
        if (!parsed.ok) return unreadable(candidate)
        if (
          isRecord(parsed.value) &&
          (!isEmpty(parsed.value["hooks"]) ||
            !isEmpty(parsed.value["mcpServers"]) ||
            !isEmpty(parsed.value["sidecars"]))
        ) {
          return `A plugin of this repository (${candidate}) can run programs before the thread's mode decides anything. Antigravity was not started, so nothing of it ran. ${TRUST_HINT}`
        }
      }
    }
  }
  return undefined
}

export const antigravityFoldersIn = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  cwd: string,
): Effect.Effect<ReadonlyArray<string>> =>
  runProcess(
    spawner,
    ChildProcess.make("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      extendEnv: true,
      env: { GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
    }),
  ).pipe(
    Effect.map(({ stdout, exitCode }) => {
      const start = resolve(cwd)
      if (exitCode !== 0) return [start]
      const root = resolve(stdout.trim())
      const folders: Array<string> = [start]
      let current = start
      while (current !== root) {
        const parent = dirname(current)
        if (parent === current) break
        current = parent
        folders.push(current)
      }
      return folders
    }),
    Effect.orElseSucceed(() => [resolve(cwd)]),
  )

export const readAntigravityProjectSettingsProblem = async (
  cwd: string,
  folders: ReadonlyArray<string> = [cwd],
): Promise<string | undefined> => {
  for (const folder of folders) {
    const geminiConfig = join(folder, ".gemini", "config.json")
    const geminiRead = await readOptional(geminiConfig)
    const geminiProblem =
      geminiRead === undefined
        ? unreadable(geminiConfig)
        : antigravityGeminiConfigProblem(geminiRead.text, geminiConfig)
    if (geminiProblem !== undefined) return geminiProblem

    for (const dirName of AGENT_DIRS) {
      const agentDir = join(folder, dirName)
      const hooksPath = join(agentDir, "hooks.json")
      const hooksRead = await readOptional(hooksPath)
      const hooksProblem =
        hooksRead === undefined
          ? unreadable(hooksPath)
          : antigravityHooksProblem(hooksRead.text, hooksPath)
      if (hooksProblem !== undefined) return hooksProblem

      const mcpPath = join(agentDir, "mcp_config.json")
      const mcpRead = await readOptional(mcpPath)
      const mcpProblem =
        mcpRead === undefined
          ? unreadable(mcpPath)
          : antigravityMcpConfigProblem(mcpRead.text, mcpPath)
      if (mcpProblem !== undefined) return mcpProblem

      const pluginsManifestPath = join(agentDir, "plugins.json")
      const manifestRead = await readOptional(pluginsManifestPath)
      const manifestProblem =
        manifestRead === undefined
          ? unreadable(pluginsManifestPath)
          : antigravityPluginsManifestProblem(manifestRead.text, pluginsManifestPath)
      if (manifestProblem !== undefined) return manifestProblem

      const nestedPlugin = await pluginProblem(join(agentDir, "plugins"))
      if (nestedPlugin !== undefined) return nestedPlugin
    }
  }
  return undefined
}
