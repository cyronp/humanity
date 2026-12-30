import {
  type DiffHunk,
  FileAccessFailed,
  FileChangedOnDisk,
  type FileGitState,
  type FileSearchOptions,
  replaceInText,
  FileRefused,
  isNoProject,
  isSymbolQuery,
  parseSymbolGrep,
  symbolGrepPattern,
  workspacePathProblem,
  type NewEntryKind,
  SessionEnded,
} from "@humanity/contracts"
import {
  createEntry,
  deleteEntries,
  fileSearchArgs,
  parseGrep,
  renameEntry,
} from "../files/fileOps.ts"
import { revertHunk } from "@humanity/diff"
import { Context, Effect, Layer } from "effect"
import {
  readWorkspaceFile,
  workspaceVersions,
  writeWorkspaceFile,
} from "../files/workspaceFiles.ts"
import { FileSearchService } from "./FileSearchService.ts"
import { GitService } from "./GitService.ts"
import { parseBlamePorcelain } from "./gitParsers.ts"
import { SessionService } from "./SessionService.ts"

export interface WriteRequest {
  readonly path: string
  readonly content: string
  readonly bom: boolean
  readonly baseVersion: string | null
  readonly overwrite: boolean
}

const make = Effect.gen(function* () {
  const sessions = yield* SessionService
  const git = yield* GitService
  const fileSearch = yield* FileSearchService

  const folderOf = (sessionId: string) =>
    Effect.map(sessions.get(sessionId), (session) => session.worktreePath)

  const list = (sessionId: string) =>
    Effect.gen(function* () {
      const files = yield* fileSearch.files(yield* folderOf(sessionId))
      return { files: [...files].sort() }
    })

  const read = (sessionId: string, path: string) =>
    Effect.flatMap(folderOf(sessionId), (folder) => readWorkspaceFile(folder, path))

  const versions = (sessionId: string, paths: ReadonlyArray<string>) =>
    Effect.flatMap(folderOf(sessionId), (folder) => workspaceVersions(folder, paths))

  const write = (sessionId: string, request: WriteRequest) =>
    Effect.gen(function* () {
      const session = yield* sessions.get(sessionId)
      if (session.status === "ended") return yield* new SessionEnded({ sessionId })
      const saved = yield* writeWorkspaceFile(session.worktreePath, request)
      yield* sessions.noteHumanEdit(sessionId, request.path)
      return saved
    })

  const writable = (sessionId: string) =>
    Effect.gen(function* () {
      const session = yield* sessions.get(sessionId)
      if (session.status === "ended") return yield* new SessionEnded({ sessionId })
      return session.worktreePath
    })

  const create = (sessionId: string, path: string, kind: NewEntryKind) =>
    Effect.gen(function* () {
      yield* createEntry(yield* writable(sessionId), path, kind)
      yield* sessions.noteHumanChange(sessionId, { _tag: "created", path })
    })

  const renameTo = (sessionId: string, from: string, to: string) =>
    Effect.gen(function* () {
      yield* renameEntry(yield* writable(sessionId), from, to)
      yield* sessions.noteHumanChange(sessionId, { _tag: "renamed", from, to })
    })

  const remove = (sessionId: string, paths: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      yield* deleteEntries(yield* writable(sessionId), paths)
      for (const path of paths)
        yield* sessions.noteHumanChange(sessionId, { _tag: "deleted", path })
    })

  const restoreFromHead = (folder: string, path: string) =>
    Effect.gen(function* () {
      const problem = workspacePathProblem(path)
      if (problem !== undefined) return yield* new FileRefused({ path, reason: problem })
      const known = yield* git
        .execResult(folder, ["cat-file", "-e", `HEAD:./${path}`])
        .pipe(Effect.orElseSucceed(() => undefined))
      if (known?.exitCode === 0) {
        const restored = yield* git
          .execResult(folder, ["checkout", "HEAD", "--", `:(literal)${path}`])
          .pipe(Effect.orElseSucceed(() => undefined))
        if (restored?.exitCode !== 0) {
          return yield* new FileAccessFailed({
            path,
            detail: restored?.stderr.trim() || "git could not restore it.",
          })
        }
        return
      }
      yield* git
        .execResult(folder, [
          "rm",
          "--cached",
          "--quiet",
          "--ignore-unmatch",
          "--",
          `:(literal)${path}`,
        ])
        .pipe(Effect.ignore)
      yield* deleteEntries(folder, [path]).pipe(Effect.catchTag("FileNotFound", () => Effect.void))
    })

  const discard = (
    sessionId: string,
    request: {
      readonly path: string
      readonly previousPath?: string | undefined
      readonly hunk?: DiffHunk | undefined
    },
  ) =>
    Effect.gen(function* () {
      const folder = yield* writable(sessionId)
      const { path, hunk } = request
      if (hunk === undefined) {
        yield* restoreFromHead(folder, path)
        if (request.previousPath !== undefined && request.previousPath !== path) {
          yield* restoreFromHead(folder, request.previousPath)
        }
      } else {
        const opened = yield* readWorkspaceFile(folder, path)
        if (opened._tag !== "Text") {
          return yield* new FileRefused({
            path,
            reason: "Only a text file's hunk can be discarded.",
          })
        }
        const reverted = revertHunk(opened.content, hunk)
        if (reverted === undefined) {
          return yield* new FileChangedOnDisk({ path, version: opened.version })
        }
        yield* writeWorkspaceFile(folder, {
          path,
          content: reverted,
          bom: opened.bom,
          baseVersion: opened.version,
          overwrite: false,
        })
      }
      yield* sessions.noteHumanEdit(sessionId, path)
    })

  const replace = (
    sessionId: string,
    options: FileSearchOptions,
    replacement: string,
    paths: ReadonlyArray<string>,
  ) =>
    Effect.gen(function* () {
      const folder = yield* writable(sessionId)
      const files: Array<{
        path: string
        replacements: number
        version: string
        previous: string
        bom: boolean
      }> = []
      const skipped: Array<{ path: string; reason: string }> = []
      for (const path of new Set(paths)) {
        const opened = yield* readWorkspaceFile(folder, path).pipe(
          Effect.map((file) => ({ file })),
          Effect.catch((error) => Effect.succeed({ error: error.message })),
        )
        if ("error" in opened) {
          skipped.push({ path, reason: opened.error })
          continue
        }
        if (opened.file._tag !== "Text") {
          skipped.push({ path, reason: "Not a text file." })
          continue
        }
        const replaced = replaceInText(opened.file.content, options, replacement)
        if (replaced.count === 0) continue
        const saved = yield* writeWorkspaceFile(folder, {
          path,
          content: replaced.content,
          bom: opened.file.bom,
          baseVersion: opened.file.version,
          overwrite: false,
        }).pipe(
          Effect.map((file) => ({ file })),
          Effect.catch((error) => Effect.succeed({ error: error.message })),
        )
        if ("error" in saved) {
          skipped.push({ path, reason: saved.error })
          continue
        }
        files.push({
          path,
          replacements: replaced.count,
          version: saved.file.version,
          previous: opened.file.content,
          bom: opened.file.bom,
        })
        yield* sessions.noteHumanEdit(sessionId, path)
      }
      return {
        files,
        replacements: files.reduce((sum, file) => sum + file.replacements, 0),
        skipped,
      }
    })

  const gitState = (sessionId: string, path: string, blame: boolean) =>
    Effect.gen(function* () {
      const problem = workspacePathProblem(path)
      if (problem !== undefined) return yield* new FileRefused({ path, reason: problem })
      const folder = yield* folderOf(sessionId)
      const shown = yield* git
        .execResult(folder, ["show", `HEAD:./${path}`])
        .pipe(Effect.orElseSucceed(() => undefined))
      const head =
        shown === undefined || shown.exitCode !== 0 || shown.stdout.includes("\0")
          ? null
          : shown.stdout
      if (!blame) return { head, blame: null } satisfies FileGitState
      const blamed = yield* git
        .execResult(folder, ["blame", "--porcelain", "--", path])
        .pipe(Effect.orElseSucceed(() => undefined))
      return {
        head,
        blame:
          blamed === undefined || blamed.exitCode !== 0
            ? null
            : parseBlamePorcelain(blamed.stdout).map((range) => ({ ...range, avatarUrl: null })),
      } satisfies FileGitState
    })

  const symbols = (sessionId: string, query: string) =>
    Effect.gen(function* () {
      if (!isSymbolQuery(query)) return []
      const session = yield* sessions.get(sessionId)
      const result = yield* git
        .execResult(session.worktreePath, [
          "grep",
          "-n",
          "-I",
          "-i",
          "-E",
          isNoProject(session.projectId) ? "--no-index" : "--untracked",
          "--exclude-standard",
          "--null",
          "--no-color",
          "--max-count=5",
          "-e",
          symbolGrepPattern(query),
        ])
        .pipe(Effect.orElseSucceed(() => undefined))
      if (result === undefined || result.exitCode !== 0) return []
      return parseSymbolGrep(result.stdout, query)
    })

  const search = (sessionId: string, options: FileSearchOptions) =>
    Effect.gen(function* () {
      if (options.query === "") return { files: [], matches: 0, truncated: false }
      const session = yield* sessions.get(sessionId)
      const result = yield* git.execResult(
        session.worktreePath,
        fileSearchArgs({ ...options, repository: !isNoProject(session.projectId) }),
      )
      if (result.exitCode === 1 && result.stderr.trim() === "") {
        return { files: [], matches: 0, truncated: false }
      }
      if (result.exitCode !== 0) {
        return yield* new FileRefused({
          path: options.query,
          reason: result.stderr.trim().replace(/^fatal: /, "") || "The search could not run.",
        })
      }
      return parseGrep(result.stdout)
    })

  return {
    list,
    changes: (sessionId: string) =>
      Effect.gen(function* () {
        const session = yield* sessions.get(sessionId)
        if (isNoProject(session.projectId)) return []
        return (yield* git.status(session.worktreePath)).entries
      }),
    read,
    versions,
    write,
    create,
    rename: renameTo,
    remove,
    discard,
    search,
    replace,
    gitState,
    symbols,
  }
})

export class FilesService extends Context.Service<FilesService, Effect.Success<typeof make>>()(
  "humanity/FilesService",
) {
  static readonly layer = Layer.effect(FilesService, make)
}
