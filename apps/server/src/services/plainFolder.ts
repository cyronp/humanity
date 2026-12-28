import { foldersNamedIn } from "@humanity/contracts"
import { Effect } from "effect"
import type { Dirent } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { join, posix, resolve, win32 } from "node:path"
import { expandHome } from "../paths.ts"
import type { GitService } from "./GitService.ts"

export const MAX_LISTED_FILES = 20_000
export const MAX_SCANNED_REPOSITORIES = 20
const REPOSITORY_DEPTH = 3
const SKIPPED = new Set([".git", "node_modules", ".venv", "__pycache__"])

const entriesOf = (folder: string): Promise<ReadonlyArray<Dirent>> =>
  readdir(folder, { withFileTypes: true }).catch(() => [])

export const filesIn = (folder: string): Effect.Effect<ReadonlyArray<string>> =>
  Effect.promise(async () => {
    const files: Array<string> = []
    const waiting = [""]
    for (let at = 0; at < waiting.length && files.length < MAX_LISTED_FILES; at++) {
      const inside = waiting[at] ?? ""
      for (const entry of await entriesOf(join(folder, inside))) {
        const path = `${inside}${entry.name}`
        if (entry.isDirectory()) {
          if (!SKIPPED.has(entry.name)) waiting.push(`${path}/`)
        } else if (entry.isFile() && files.length < MAX_LISTED_FILES) files.push(path)
      }
    }
    return files
  })

const repositoriesUnder = async (folder: string): Promise<ReadonlyArray<string>> => {
  const found: Array<string> = []
  let level = [folder]
  for (let depth = 0; depth <= REPOSITORY_DEPTH && level.length > 0; depth++) {
    const next: Array<string> = []
    for (const each of level) {
      const entries = await entriesOf(each)
      if (entries.some((entry) => entry.name === ".git")) found.push(each)
      for (const entry of entries) {
        if (entry.isDirectory() && !SKIPPED.has(entry.name)) next.push(join(each, entry.name))
      }
    }
    level = next
  }
  return found
}

export const folderFromShell = (
  named: string,
  from: string,
  platform: NodeJS.Platform = process.platform,
): string => {
  const paths = platform === "win32" ? win32 : posix
  const drive = platform === "win32" ? /^\/([A-Za-z])(\/.*)?$/.exec(named) : null
  const path =
    drive === null ? expandHome(named, homedir()) : `${drive[1] ?? "c"}:${drive[2] ?? "/"}`
  return paths.isAbsolute(path) ? path : paths.resolve(from, path)
}

const isFolder = (path: string) =>
  Effect.promise(() =>
    stat(path).then(
      (info) => info.isDirectory(),
      () => false,
    ),
  )

export interface CommandRepositories {
  readonly repositories: ReadonlyArray<string>
  readonly complete: boolean
}

export const repositoriesOf = (
  git: Pick<GitService["Service"], "repositoryRoot">,
  folder: string,
  command: string,
): Effect.Effect<CommandRepositories> =>
  Effect.gen(function* () {
    const rootOf = (path: string) =>
      git.repositoryRoot(path).pipe(Effect.orElseSucceed(() => undefined))
    const found = new Set<string>()
    let complete = true
    let from = folder
    for (const named of foldersNamedIn(command)) {
      const path = folderFromShell(named, from)
      if (!(yield* isFolder(path))) {
        complete = false
        continue
      }
      from = path
      const root = yield* rootOf(path.replace(/[\\/]\.git[\\/]?$/, ""))
      if (root !== undefined) found.add(root)
    }
    const own = yield* rootOf(folder)
    if (own !== undefined) found.add(own)
    for (const each of yield* Effect.promise(() => repositoriesUnder(folder))) {
      found.add(resolve(each))
    }
    const repositories = [...found]
    return {
      repositories: repositories.slice(0, MAX_SCANNED_REPOSITORIES),
      complete:
        complete && repositories.length > 0 && repositories.length <= MAX_SCANNED_REPOSITORIES,
    }
  })
