import { GitCommandFailed, isCopiedFilePattern } from "@humanity/contracts"
import { Effect, type FileSystem, Schedule } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"
import { createHash } from "node:crypto"
import { copyFile, lstat, mkdir, readdir, realpath } from "node:fs/promises"
import { dirname, join, relative, sep } from "node:path"
import { isInsideDir } from "../paths.ts"
import { runProcess } from "../process.ts"

export const MAX_COPIED_BYTES = 5 * 1024 * 1024

export const TEARDOWN_TIMEOUT_MS = 120_000

const UNTIL_FREE = { schedule: Schedule.spaced("100 millis"), times: 50 }

export const PORT_OFFSET_SLOTS = 100

export const portOffsetOf = (sessionId: string): number =>
  (Number.parseInt(createHash("sha256").update(sessionId).digest("hex").slice(0, 6), 16) %
    PORT_OFFSET_SLOTS) *
  10

export interface LifecycleTarget {
  readonly sessionId: string
  readonly worktreePath: string
  readonly rootPath: string
  readonly branch: string | null
}

export const lifecycleEnv = (target: LifecycleTarget): Readonly<Record<string, string>> => ({
  HUMANITY_WORKTREE_PATH: target.worktreePath,
  HUMANITY_ROOT_PATH: target.rootPath,
  HUMANITY_BRANCH: target.branch ?? "",
  HUMANITY_SESSION_ID: target.sessionId,
  HUMANITY_PORT_OFFSET: String(portOffsetOf(target.sessionId)),
})

const nameMatcher = (pattern: string) =>
  new RegExp(
    `^${pattern
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join("[^/\\\\]*")}$`,
  )

const exists = async (path: string) => {
  try {
    await lstat(path)
    return true
  } catch {
    return false
  }
}

const candidates = async (root: string, pattern: string): Promise<ReadonlyArray<string>> => {
  const normalized = pattern.trim().replaceAll("\\", "/").replace(/^\.\//, "")
  const segments = normalized.split("/")
  const last = segments.pop() ?? ""
  if (segments.some((segment) => segment.includes("*"))) return []
  const folder = segments.join("/")
  if (!last.includes("*")) return [normalized]
  const names = await readdir(join(root, folder)).catch(() => [] as Array<string>)
  const matcher = nameMatcher(last)
  return names
    .filter((name) => matcher.test(name))
    .map((name) => (folder === "" ? name : `${folder}/${name}`))
}

export const copyIgnoredFiles = (
  root: string,
  worktree: string,
  patterns: ReadonlyArray<string>,
): Effect.Effect<{
  readonly copied: ReadonlyArray<string>
  readonly skipped: ReadonlyArray<string>
}> =>
  Effect.tryPromise(async () => {
    const copied: Array<string> = []
    const skipped: Array<string> = []
    if (patterns.length === 0) return { copied, skipped }
    const rootReal = await realpath(root)
    const worktreeReal = await realpath(worktree)
    for (const pattern of patterns) {
      if (!isCopiedFilePattern(pattern)) {
        skipped.push(pattern)
        continue
      }
      for (const path of await candidates(root, pattern)) {
        const source = join(root, path)
        const stat = await lstat(source).catch(() => undefined)
        if (stat === undefined) continue
        if (!stat.isFile() || stat.size > MAX_COPIED_BYTES) {
          skipped.push(path)
          continue
        }
        const real = await realpath(source).catch(() => undefined)
        if (real === undefined || !isInsideDir(rootReal, real)) {
          skipped.push(path)
          continue
        }
        const target = join(worktreeReal, relative(rootReal, real))
        if (!isInsideDir(worktreeReal, target) || target.split(sep).includes(".git")) {
          skipped.push(path)
          continue
        }
        if (await exists(target)) continue
        const parent = dirname(target)
        await mkdir(parent, { recursive: true })
        const parentReal = await realpath(parent)
        if (parentReal !== worktreeReal && !isInsideDir(worktreeReal, parentReal)) {
          skipped.push(path)
          continue
        }
        await copyFile(real, target)
        copied.push(path)
      }
    }
    return { copied, skipped }
  }).pipe(Effect.orElseSucceed(() => ({ copied: [], skipped: [...patterns] })))

export const runTeardown = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  script: string,
  cwd: string,
  env: Readonly<Record<string, string>>,
) =>
  runProcess(
    spawner,
    ChildProcess.make(script, [], { cwd, shell: true, extendEnv: true, env: { ...env } }),
  ).pipe(
    Effect.timeoutOption(TEARDOWN_TIMEOUT_MS),
    Effect.map((ran) =>
      ran._tag === "None"
        ? { ok: false as const, detail: "it did not finish within two minutes" }
        : ran.value.exitCode === 0
          ? { ok: true as const, detail: "" }
          : { ok: false as const, detail: `it exited with code ${ran.value.exitCode}` },
    ),
    Effect.catch((error) => Effect.succeed({ ok: false as const, detail: String(error) })),
  )

export const removeOnceFree = (fs: FileSystem.FileSystem, folder: string) =>
  fs.remove(folder, { recursive: true, force: true }).pipe(
    Effect.retry(UNTIL_FREE),
    Effect.mapError(
      (error) =>
        new GitCommandFailed({
          args: ["worktree", "remove", "--force", "--", folder],
          exitCode: 1,
          stderr: error.message,
        }),
    ),
  )
