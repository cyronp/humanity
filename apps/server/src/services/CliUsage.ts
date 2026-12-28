import type { AgentProvider } from "@humanity/contracts"
import { Context, Deferred, Effect, Layer, Option, Schedule, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { readdir, stat } from "node:fs/promises"
import { basename, join, resolve } from "node:path"
import { Antigravity } from "../antigravity/Antigravity.ts"
import { ClaudeCode } from "../claude/ClaudeCode.ts"
import { Codex } from "../codex/Codex.ts"
import { type CliUsageFile, UsageRepo } from "../db/UsageRepo.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { readAntigravityUsage } from "../usage/antigravityLog.ts"
import { CLAUDE_MARKERS, ClaudeLogState, claudeLogReader } from "../usage/claudeLog.ts"
import type { CliUsageRow } from "../usage/cliUsageRow.ts"
import { CODEX_MARKERS, CodexLogState, codexLogReader } from "../usage/codexLog.ts"
import { readJsonLines } from "../usage/jsonLines.ts"
import { decode } from "../unknown.ts"

const SYNC_INTERVAL = "5 minutes"
const FIRST_SYNC_DELAY = "10 seconds"
const REPORT_WAIT = "1500 millis"

const AntigravityLogState = Schema.Struct({ humanity: Schema.optional(Schema.Boolean) })

const FromJson = <S extends Schema.Constraint>(schema: S) => {
  const read = decode(schema)
  return (text: string | undefined): S["Type"] | undefined => {
    if (text === undefined) return undefined
    try {
      return Option.getOrUndefined(read(JSON.parse(text)))
    } catch {
      return undefined
    }
  }
}
const claudeState = FromJson(ClaudeLogState)
const codexState = FromJson(CodexLogState)
const antigravityState = FromJson(AntigravityLogState)

interface Read {
  readonly rows: ReadonlyArray<CliUsageRow>
  readonly readTo: number
  readonly state: unknown
}

type ReadFile = (path: string, known: CliUsageFile | undefined) => Promise<Read>

interface LogReader<State> {
  readonly read: (value: unknown) => CliUsageRow | undefined
  readonly state: () => State
}

const readLog =
  <State>(
    markers: ReadonlyArray<string>,
    stateOf: (text: string | undefined) => State | undefined,
    empty: State,
    readerFrom: (state: State) => LogReader<State>,
  ): ReadFile =>
  async (path, known) => {
    const saved = stateOf(known?.state)
    const reader = readerFrom(saved ?? empty)
    const rows: Array<CliUsageRow> = []
    const readTo = await readJsonLines(
      path,
      saved === undefined ? 0 : (known?.readTo ?? 0),
      markers,
      (value) => {
        const row = reader.read(value)
        if (row !== undefined) rows.push(row)
      },
    )
    return { rows, readTo, state: reader.state() }
  }

const readClaude = readLog(CLAUDE_MARKERS, claudeState, {}, claudeLogReader)
const readCodex = readLog(CODEX_MARKERS, codexState, {}, codexLogReader)

const readAntigravity =
  (humanity: ReadonlySet<string>): ReadFile =>
  async (path, known) => {
    const conversationId = basename(path, ".db")
    if (antigravityState(known?.state)?.humanity === true || humanity.has(conversationId)) {
      return { rows: [], readTo: 0, state: { humanity: true } }
    }
    return { rows: readAntigravityUsage(path, conversationId), readTo: 0, state: {} }
  }

const isMissing = (cause: unknown): boolean =>
  cause instanceof Error && "code" in cause && (cause.code === "ENOENT" || cause.code === "ENOTDIR")

const filesIn = async (dir: string, extension: string): Promise<ReadonlyArray<string>> => {
  try {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true })
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
      .map((entry) => join(entry.parentPath, entry.name))
  } catch (cause) {
    if (isMissing(cause)) return []
    throw cause
  }
}

export class CliUsage extends Context.Service<
  CliUsage,
  {
    readonly sync: Effect.Effect<void>
    readonly refresh: Effect.Effect<boolean>
  }
>()("humanity/CliUsage") {
  static readonly layer = Layer.effect(
    CliUsage,
    Effect.gen(function* () {
      const config = yield* ServerConfig
      const claude = yield* ClaudeCode
      const codex = yield* Codex
      const antigravity = yield* Antigravity
      const usage = yield* UsageRepo
      const sql = yield* SqlClient.SqlClient
      const scope = yield* Effect.scope

      const accountDirs = (
        table: "claude_accounts" | "codex_accounts" | "antigravity_accounts",
        accountsDir: string,
      ) =>
        SqlSchema.findAll({
          Request: Schema.Void,
          Result: Schema.Struct({ id: Schema.String, config_dir: Schema.NullOr(Schema.String) }),
          execute: () => sql`SELECT id, config_dir FROM ${sql(table)}`,
        })(undefined).pipe(
          Effect.map((rows) => rows.map((row) => row.config_dir ?? join(accountsDir, row.id))),
          Effect.orDie,
        )

      const readFiles = (
        homes: ReadonlyArray<string>,
        folders: ReadonlyArray<string>,
        extension: string,
        read: ReadFile,
      ) =>
        Effect.gen(function* () {
          const known = yield* usage.cliFiles
          const dirs = new Set(
            homes.flatMap((home) => folders.map((folder) => resolve(home, folder))),
          )
          for (const dir of dirs) {
            const paths = yield* Effect.tryPromise(() => filesIn(dir, extension)).pipe(
              Effect.catch((error) =>
                Effect.as(
                  Effect.logWarning(`Could not list the CLI usage in ${dir}`, String(error.cause)),
                  [],
                ),
              ),
            )
            for (const path of paths) {
              yield* readFile(path, known.get(path), read).pipe(
                Effect.catch((error) =>
                  Effect.logWarning(`Could not read the CLI usage in ${path}`, String(error.cause)),
                ),
              )
            }
          }
        })

      const readFile = (path: string, known: CliUsageFile | undefined, read: ReadFile) =>
        Effect.gen(function* () {
          const { size, mtimeMs: mtime } = yield* Effect.tryPromise(() => stat(path))
          if (known !== undefined && known.size === size && known.mtime === mtime) return
          const grown = known !== undefined && size >= known.readTo ? known : undefined
          const { rows, readTo, state } = yield* Effect.tryPromise(() => read(path, grown))
          yield* usage.recordCli({ path, size, mtime, readTo, state: JSON.stringify(state) }, rows)
        })

      const homesOf = (
        provider: Extract<AgentProvider, "claude-code" | "codex" | "antigravity">,
      ) => {
        switch (provider) {
          case "claude-code":
            return Effect.map(accountDirs("claude_accounts", config.accountsDir), (dirs) => [
              claude.configDir,
              ...dirs,
            ])
          case "codex":
            return Effect.map(accountDirs("codex_accounts", config.codexAccountsDir), (dirs) => [
              codex.home,
              ...dirs,
            ])
          case "antigravity":
            return Effect.map(
              accountDirs("antigravity_accounts", config.antigravityAccountsDir),
              (dirs) => [antigravity.home, ...dirs],
            )
        }
      }

      const readAll = Effect.gen(function* () {
        yield* readFiles(yield* homesOf("claude-code"), ["projects"], ".jsonl", readClaude)
        yield* readFiles(
          yield* homesOf("codex"),
          ["sessions", "archived_sessions"],
          ".jsonl",
          readCodex,
        )
        yield* readFiles(
          yield* homesOf("antigravity"),
          ["antigravity-cli/conversations"],
          ".db",
          readAntigravity(yield* usage.humanityConversations("antigravity")),
        )
      })

      let running: Deferred.Deferred<void> | undefined

      const start = Effect.gen(function* () {
        if (running !== undefined) return running
        const done = Deferred.makeUnsafe<void>()
        running = done
        yield* readAll.pipe(
          Effect.ensuring(
            Effect.suspend(() => {
              running = undefined
              return Deferred.succeed(done, undefined)
            }),
          ),
          Effect.forkIn(scope),
        )
        return done
      })

      const sync = Effect.flatMap(start, Deferred.await)

      return CliUsage.of({
        sync,
        refresh: sync.pipe(Effect.timeoutOption(REPORT_WAIT), Effect.map(Option.isNone)),
      })
    }),
  )

  static readonly background = Layer.effectDiscard(
    Effect.gen(function* () {
      const usage = yield* CliUsage
      yield* usage.sync.pipe(
        Effect.repeat(Schedule.spaced(SYNC_INTERVAL)),
        Effect.delay(FIRST_SYNC_DELAY),
        Effect.forkScoped,
      )
    }),
  )
}
