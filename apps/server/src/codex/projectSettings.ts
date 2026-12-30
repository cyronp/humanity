import { Effect } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"
import { readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { runProcess } from "../process.ts"
import { isRecord } from "../unknown.ts"

const TRUST_HINT = `If you trust this repository, turn on "Use this repository's agent settings" in Settings, under Projects, then send your message again.`

const unreadable = (path: string) =>
  `Humanity could not read ${path}, so it cannot tell whether this repository's Codex settings would run programs of their own. ${TRUST_HINT}`

const isMissing = (cause: unknown) =>
  isRecord(cause) && (cause["code"] === "ENOENT" || cause["code"] === "ENOTDIR")

const isEmpty = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  value === false ||
  (typeof value === "string" && value.trim() === "") ||
  (Array.isArray(value) && value.length === 0) ||
  (isRecord(value) && Object.keys(value).length === 0)

export const codexHooksProblem = (text: string | undefined, path: string): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""))
  } catch {
    return unreadable(path)
  }
  if (!isRecord(parsed)) return unreadable(path)
  const active = Object.values(parsed).some((value) => !isEmpty(value))
  if (!active) return undefined
  return `This repository's Codex hooks (${path}) can run programs before the thread's mode decides anything. Codex was not started, so nothing of them ran. ${TRUST_HINT}`
}

const RUNNING_TOML_SECTION = /^\[\s*\[?\s*(mcp_servers|hooks|shell_environment_policy)(?:[.\s\]])?/
const RUNNING_TOML_KEY =
  /^(notify|mcp_servers|hooks|shell_environment_policy|credential_store|cli_auth_credentials_store)\s*(?:=|\.)/

export const codexConfigProblem = (text: string | undefined, path: string): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  const found = new Set<string>()
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim()
    if (line === "" || line.startsWith("#")) continue
    const section = RUNNING_TOML_SECTION.exec(line)?.[1]
    if (section !== undefined) found.add(section)
    const key = RUNNING_TOML_KEY.exec(line)?.[1]
    if (key !== undefined) found.add(key)
  }
  if (found.size === 0) return undefined
  return `This repository's Codex settings (${path}) can run programs before the thread's mode decides anything: ${[...found].map((key) => `"${key}"`).join(", ")}. Codex was not started, so nothing of them ran. ${TRUST_HINT}`
}

const readOptional = (path: string) =>
  readFile(path, "utf8").then(
    (text) => ({ text }) as const,
    (cause: unknown) => (isMissing(cause) ? ({ text: undefined } as const) : undefined),
  )

export const codexFoldersIn = (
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

export const readCodexProjectSettingsProblem = async (
  cwd: string,
  folders: ReadonlyArray<string> = [cwd],
): Promise<string | undefined> => {
  for (const folder of folders) {
    const hooksPath = join(folder, ".codex", "hooks.json")
    const hooksRead = await readOptional(hooksPath)
    const hooksProblem =
      hooksRead === undefined ? unreadable(hooksPath) : codexHooksProblem(hooksRead.text, hooksPath)
    if (hooksProblem !== undefined) return hooksProblem

    const configPath = join(folder, ".codex", "config.toml")
    const configRead = await readOptional(configPath)
    const configProblem =
      configRead === undefined
        ? unreadable(configPath)
        : codexConfigProblem(configRead.text, configPath)
    if (configProblem !== undefined) return configProblem
  }
  return undefined
}
