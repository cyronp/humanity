import {
  type AgentProvider,
  DEFAULT_ACCOUNT,
  type ImportCandidate,
  type ImportListing,
  type ImportPreview,
  ImportUnavailable,
  isNoProject,
  newThreadAutonomy,
  type Project,
  type ProjectNotFound,
  PROVIDER_NAMES,
  type Session,
  SessionId,
} from "@humanity/contracts"
import { Context, Effect, Layer, Option, Semaphore } from "effect"
import { randomUUID } from "node:crypto"
import { open, readdir, readFile, stat } from "node:fs/promises"
import { basename, join } from "node:path"
import { buildHandoff, historyEntries, latestPlan } from "../agent/handoff.ts"
import { ClaudeCode } from "../claude/ClaudeCode.ts"
import { importTranscript } from "../claude/transcript.ts"
import { Codex } from "../codex/Codex.ts"
import { SessionRepo } from "../db/SessionRepo.ts"
import { UsageRepo } from "../db/UsageRepo.ts"
import { isInsideDir, isSamePath } from "../paths.ts"
import { CliTranscripts } from "./CliTranscripts.ts"
import { GitService } from "./GitService.ts"
import { claudeHead, codexHead, parsedLines, rowsOfEntries } from "./importedRows.ts"
import { PreferencesService } from "./PreferencesService.ts"
import { ProjectService } from "./ProjectService.ts"
import { ProviderAccounts } from "./ProviderAccounts.ts"
import { SessionEvents } from "./SessionEvents.ts"

const HEAD_BYTES = 256 * 1024
const MAX_FILE_BYTES = 128 * 1024 * 1024
const MAX_FILES = 300
const PREVIEW_ENTRIES = 200
const PREVIEW_TEXT = 1_500
const CONVERSATION = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i

type Readable = Extract<AgentProvider, "claude-code" | "codex">

interface Found extends ImportCandidate {
  readonly provider: Readable
  readonly file: string
  readonly mtime: number
  readonly configDir: string | undefined
}

const refuse = (reason: string) => new ImportUnavailable({ reason })

const isMissing = (cause: unknown) =>
  cause instanceof Error && "code" in cause && (cause.code === "ENOENT" || cause.code === "ENOTDIR")

const headOf = async (path: string): Promise<string> => {
  const file = await open(path, "r")
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0)
    const text = buffer.toString("utf8", 0, bytesRead)
    // The last line may be cut in the middle.
    return bytesRead < HEAD_BYTES ? text : text.slice(0, text.lastIndexOf("\n"))
  } finally {
    await file.close()
  }
}

const newestFiles = async (
  dir: string,
  recursive: boolean,
): Promise<ReadonlyArray<{ readonly path: string; readonly mtime: number }>> => {
  try {
    const entries = await readdir(dir, { recursive, withFileTypes: true })
    const files = await Promise.all(
      entries
        .filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"))
        .map(async (entry) => {
          const path = join(entry.parentPath, entry.name)
          return { path, mtime: Math.floor((await stat(path)).mtimeMs) }
        }),
    )
    return files.toSorted((a, b) => b.mtime - a.mtime).slice(0, MAX_FILES)
  } catch (cause) {
    if (isMissing(cause)) return []
    throw cause
  }
}

export class ImportService extends Context.Service<
  ImportService,
  {
    readonly list: (projectId: string) => Effect.Effect<ImportListing, ProjectNotFound>
    readonly preview: (
      projectId: string,
      candidateId: string,
    ) => Effect.Effect<ImportPreview, ProjectNotFound | ImportUnavailable>
    readonly run: (
      projectId: string,
      candidateId: string,
    ) => Effect.Effect<Session, ProjectNotFound | ImportUnavailable>
  }
>()("humanity/ImportService") {
  static readonly layer = Layer.effect(
    ImportService,
    Effect.gen(function* () {
      const claude = yield* ClaudeCode
      const codex = yield* Codex
      const accounts = yield* ProviderAccounts
      const transcripts = yield* CliTranscripts
      const repo = yield* SessionRepo
      const usage = yield* UsageRepo
      const projects = yield* ProjectService
      const preferences = yield* PreferencesService
      const git = yield* GitService
      const events = yield* SessionEvents
      const lock = yield* Semaphore.make(1)

      const claudeFiles = async (home: string, folder: string) => {
        const root = join(home, "projects")
        const encoded = folder.replace(/[^A-Za-z0-9]/g, "-").toLowerCase()
        let names: ReadonlyArray<string>
        try {
          names = await readdir(root)
        } catch (cause) {
          if (isMissing(cause)) return []
          throw cause
        }
        const own = names.filter((name) => name.toLowerCase().startsWith(encoded))
        const files = (await Promise.all(own.map((name) => newestFiles(join(root, name), false))))
          .flat()
          .filter((file) => CONVERSATION.test(basename(file.path, ".jsonl")))
        return files.toSorted((a, b) => b.mtime - a.mtime).slice(0, MAX_FILES)
      }

      const codexFiles = async (home: string) =>
        (
          await Promise.all(
            ["sessions", "archived_sessions"].map((name) => newestFiles(join(home, name), true)),
          )
        ).flat()

      const conversationsIn = async (provider: Readable, home: string, folder: string) => {
        const files =
          provider === "claude-code" ? await claudeFiles(home, folder) : await codexFiles(home)
        const found: Array<{
          readonly id: string
          readonly folder: string
          readonly title: string
          readonly file: string
          readonly mtime: number
        }> = []
        let unreadable = 0
        for (const file of files) {
          const text = await headOf(file.path).catch(() => undefined)
          if (text === undefined) {
            unreadable += 1
            continue
          }
          const head =
            provider === "claude-code"
              ? { id: basename(file.path, ".jsonl"), ...claudeHead(text) }
              : codexHead(text)
          if (head?.folder === undefined || head.title === undefined) continue
          if (!isSamePath(head.folder, folder) && !isInsideDir(folder, head.folder)) continue
          found.push({
            id: head.id,
            folder: head.folder,
            title: head.title,
            file: file.path,
            mtime: file.mtime,
          })
        }
        return { found, unreadable }
      }

      const search = (project: Project) =>
        Effect.gen(function* () {
          const index = yield* repo.importIndex
          const candidates: Array<Found> = []
          const problems: Array<string> = []
          for (const provider of ["claude-code", "codex"] as const) {
            const own = yield* usage.humanityConversations(provider)
            const defaultHome = provider === "claude-code" ? claude.configDir : codex.home
            for (const account of yield* accounts[provider].accounts({ refresh: false })) {
              const configDir = yield* accounts[provider].configDirFor(account.id)
              const name = `${PROVIDER_NAMES[provider]}, ${account.name}`
              const read = yield* Effect.tryPromise(() =>
                conversationsIn(provider, configDir ?? defaultHome, project.localPath),
              ).pipe(
                Effect.catch((error) => {
                  problems.push(`${name}: its conversations could not be read.`)
                  return Effect.as(
                    Effect.logWarning(`Could not list conversations of ${name}`, error),
                    { found: [], unreadable: 0 },
                  )
                }),
              )
              if (read.unreadable > 0) {
                problems.push(
                  `${name}: ${read.unreadable} ${read.unreadable === 1 ? "file" : "files"} could not be read.`,
                )
              }
              const connected = account.status.connection._tag === "Connected"
              for (const each of read.found) {
                const imported = index.bySource.get(each.id)?.sessionId ?? null
                if (imported === null && (own.has(each.id) || index.sdkSessionIds.has(each.id))) {
                  continue
                }
                const native = isSamePath(each.folder, project.localPath)
                candidates.push({
                  id: `${provider}:${account.id}:${each.id}`,
                  provider,
                  accountId: account.id,
                  accountName: account.name,
                  conversationId: each.id,
                  folder: each.folder,
                  title: each.title,
                  updatedAt: new Date(each.mtime).toISOString(),
                  resume: native ? "native" : "handoff",
                  resumeNote: !native
                    ? "It ran in another folder, so it can't be resumed here. A new session gets a record of it."
                    : connected
                      ? null
                      : "Nobody is signed in to this account. Sign in before you go on with it.",
                  imported,
                  file: each.file,
                  mtime: each.mtime,
                  configDir,
                })
              }
            }
          }
          return {
            candidates: candidates.toSorted((a, b) => b.mtime - a.mtime),
            problems,
          }
        })

      const shown = ({
        file: _file,
        mtime: _mtime,
        configDir: _configDir,
        ...candidate
      }: Found): ImportCandidate => candidate

      const list = Effect.fn("ImportService.list")(function* (projectId: string) {
        const project = yield* projects.get(projectId)
        if (isNoProject(project.id)) return { candidates: [], problems: [] }
        const { candidates, problems } = yield* search(project)
        return { candidates: candidates.map(shown), problems }
      })

      const find = (projectId: string, candidateId: string) =>
        Effect.gen(function* () {
          const project = yield* projects.get(projectId)
          const candidate = (yield* search(project)).candidates.find(
            (each) => each.id === candidateId,
          )
          if (candidate === undefined) {
            return yield* refuse("This conversation is not on this computer any more.")
          }
          return { project, candidate }
        })

      const readCandidate = (candidate: Found, sessionId: SessionId) =>
        Effect.gen(function* () {
          const info = yield* Effect.tryPromise(() => stat(candidate.file)).pipe(
            Effect.mapError(() => refuse("The file of this conversation is gone.")),
          )
          if (info.size > MAX_FILE_BYTES) {
            return yield* refuse("This conversation is too large to import.")
          }
          const text = yield* Effect.tryPromise(() => readFile(candidate.file, "utf8")).pipe(
            Effect.mapError(() => refuse("The file of this conversation could not be read.")),
          )
          const { values, skipped } = parsedLines(text)
          const rows =
            candidate.provider === "claude-code"
              ? importTranscript(sessionId, values, candidate.updatedAt)
              : rowsOfEntries(
                  sessionId,
                  (yield* transcripts
                    .read(
                      {
                        provider: candidate.provider,
                        sessionId: candidate.conversationId,
                        folder: candidate.folder,
                        configDir: candidate.configDir,
                      },
                      { done: 0 },
                    )
                    .pipe(Effect.mapError((error) => refuse(error.reason)))).entries,
                  candidate.updatedAt,
                )
          if (!rows.messages.some(({ message }) => message.content._tag === "user")) {
            return yield* refuse("There is nothing to import in this conversation.")
          }
          return { messages: rows.messages, toolCalls: rows.toolCalls, skipped }
        })

      const handoffOf = (
        candidate: Found,
        rows: Effect.Success<ReturnType<typeof readCandidate>>,
      ) => {
        const entries = historyEntries(
          rows.messages.map(({ message }) => message),
          rows.toolCalls,
          candidate.provider,
        )
        const handoff = buildHandoff({
          entries,
          since: 1,
          from: candidate.provider,
          to: candidate.provider,
          resumed: false,
          plan: latestPlan(rows.toolCalls),
          reason: "import",
        })
        return { entries, text: handoff?.text ?? null }
      }

      const preview = Effect.fn("ImportService.preview")(function* (
        projectId: string,
        candidateId: string,
      ) {
        const { candidate } = yield* find(projectId, candidateId)
        const rows = yield* readCandidate(candidate, SessionId.make("preview"))
        const { entries, text } = handoffOf(candidate, rows)
        return {
          candidate: shown(candidate),
          messages: rows.messages.length,
          toolCalls: rows.toolCalls.length,
          skipped: rows.skipped,
          entries: entries.slice(-PREVIEW_ENTRIES).map((entry) => ({
            kind: entry.kind,
            text:
              entry.text.length <= PREVIEW_TEXT
                ? entry.text
                : `${entry.text.slice(0, PREVIEW_TEXT)}…`,
          })),
          handoff: text ?? "",
        }
      })

      const run = (projectId: string, candidateId: string) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const { project, candidate } = yield* find(projectId, candidateId)
            if (candidate.imported !== null) {
              const known = yield* repo.get(candidate.imported)
              if (Option.isSome(known)) return known.value
            }
            const id = SessionId.make(randomUUID())
            const rows = yield* readCandidate(candidate, id)
            const native = candidate.resume === "native"
            const synced = native && candidate.provider === "claude-code"
            const branch = yield* git.status(project.localPath).pipe(
              Effect.map((status) => status.branch ?? "HEAD"),
              Effect.orElseSucceed(() => project.defaultBranch),
            )
            const session: Session = {
              id,
              projectId: project.id,
              provider: candidate.provider,
              sdkSessionId: native ? candidate.conversationId : null,
              title: candidate.title,
              branch,
              worktreePath: project.localPath,
              inWorktree: false,
              model: null,
              effort: null,
              autonomy: newThreadAutonomy(project, yield* preferences.pinnedDefaults),
              status: synced ? "ended" : "idle",
              origin: synced ? "claude-code" : "humanity",
              createdAt: rows.messages[0]?.message.createdAt || candidate.updatedAt,
              updatedAt: candidate.updatedAt,
            }
            yield* repo.writeImported({
              session,
              sourceId: candidate.conversationId,
              // Only what the history sync follows gets a time: the rest is never written over.
              mtime: synced && candidate.accountId === DEFAULT_ACCOUNT ? candidate.mtime : null,
              messages: rows.messages,
              toolCalls: rows.toolCalls,
            })
            if (candidate.accountId !== DEFAULT_ACCOUNT) {
              yield* repo.setAccountId(id, candidate.accountId)
            }
            if (!native) yield* repo.setPendingHandoff(id, handoffOf(candidate, rows).text)
            yield* events.publishListChanged
            return (yield* repo.get(id)).pipe(Option.getOrElse(() => session))
          }),
        )

      return ImportService.of({ list, preview, run })
    }),
  )
}
