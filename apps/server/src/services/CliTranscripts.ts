import { type AgentProvider, CliOpenUnavailable } from "@humanity/contracts"
import { Context, Effect, FileSystem, Layer, Option, Schema } from "effect"
import { homedir } from "node:os"
import { join } from "node:path"
import { AcpFailed } from "../acp/Connection.ts"
import {
  acpCliEntries,
  acpUserTurns,
  claudeCliEntries,
  claudeCliLineCount,
  type CliEntry,
  codexCliEntries,
  finishedCodexTurns,
} from "../agent/cliTranscript.ts"
import { Antigravity } from "../antigravity/Antigravity.ts"
import { claudeConfigDir } from "../claude/environment.ts"
import { CodexFailed } from "../codex/AppServer.ts"
import { Codex } from "../codex/Codex.ts"
import { decode, isRecord } from "../unknown.ts"

export interface CliSource {
  readonly provider: AgentProvider
  readonly sessionId: string
  readonly folder: string
  readonly configDir: string | undefined
}

export const CliCursor = Schema.Struct({
  done: Schema.Number,
  file: Schema.optional(Schema.String),
})
export type CliCursor = typeof CliCursor.Type

export interface CliReadResult {
  readonly entries: ReadonlyArray<CliEntry>
  readonly cursor: CliCursor
}

const READ_TIMEOUT = "60 seconds"
const MAX_CODEX_PAGES = 200

const unavailable = (reason: string) => new CliOpenUnavailable({ reason })

const failedRead = (error: { readonly reason: string } | Error) =>
  unavailable(
    `Humanity could not read the CLI's session: ${"reason" in error ? error.reason : error.message}`,
  )

const TurnsPage = Schema.Struct({
  data: Schema.Array(Schema.Unknown),
  nextCursor: Schema.NullOr(Schema.String),
})
const ThreadRead = Schema.Struct({
  thread: Schema.Struct({ path: Schema.optional(Schema.NullOr(Schema.String)) }),
})
const decodeTurnsPage = decode(TurnsPage)
const decodeThreadRead = decode(ThreadRead)

export class CliTranscripts extends Context.Service<
  CliTranscripts,
  {
    readonly baseline: (source: CliSource) => Effect.Effect<CliCursor, CliOpenUnavailable>
    readonly read: (
      source: CliSource,
      cursor: CliCursor,
    ) => Effect.Effect<CliReadResult, CliOpenUnavailable>
    readonly changedAt: (file: string) => Effect.Effect<number | undefined>
  }
>()("humanity/CliTranscripts") {
  static readonly layerWith = (options: { readonly claudeHome?: string | undefined } = {}) =>
    Layer.effect(
      CliTranscripts,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const codex = yield* Codex
        const antigravity = yield* Antigravity

        const claudeHome = (source: CliSource) =>
          source.configDir ?? options.claudeHome ?? claudeConfigDir(process.env, homedir())

        const claudeFile = (source: CliSource) =>
          Effect.gen(function* () {
            const projects = join(claudeHome(source), "projects")
            const name = `${source.sessionId}.jsonl`
            const encoded = join(projects, source.folder.replace(/[^A-Za-z0-9]/g, "-"), name)
            if (yield* fs.exists(encoded).pipe(Effect.orElseSucceed(() => false))) return encoded
            const folders = yield* fs.readDirectory(projects).pipe(Effect.orElseSucceed(() => []))
            for (const folder of folders) {
              const candidate = join(projects, folder, name)
              if (yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false))) {
                return candidate
              }
            }
            return yield* unavailable(
              `Claude Code has no session ${source.sessionId} in ${projects}.`,
            )
          })

        const claudeText = (file: string) =>
          fs.readFileString(file).pipe(Effect.mapError(failedRead))

        const refuseCodex = () =>
          Effect.fail(new CodexFailed({ reason: "Humanity only reads this session." }))

        const codexTurns = (source: CliSource) =>
          Effect.gen(function* () {
            const server = yield* codex.connect({
              cwd: source.folder,
              codexHome: source.configDir,
              onRequest: refuseCodex,
            })
            const turns: Array<unknown> = []
            let cursor: string | null = null
            for (let page = 0; page < MAX_CODEX_PAGES; page++) {
              const response = decodeTurnsPage(
                yield* server.request("thread/turns/list", {
                  threadId: source.sessionId,
                  sortDirection: "asc",
                  itemsView: "full",
                  ...(cursor === null ? {} : { cursor }),
                }),
              )
              if (Option.isNone(response)) break
              turns.push(...response.value.data)
              cursor = response.value.nextCursor
              if (cursor === null) break
            }
            const thread = decodeThreadRead(
              yield* server
                .request("thread/read", { threadId: source.sessionId })
                .pipe(Effect.orElseSucceed(() => undefined)),
            )
            const file = Option.getOrUndefined(thread)?.thread.path ?? undefined
            return { turns, file }
          }).pipe(Effect.scoped, Effect.timeout(READ_TIMEOUT), Effect.mapError(failedRead))

        const acpUpdates = (source: CliSource) =>
          Effect.gen(function* () {
            const updates: Array<unknown> = []
            const connection = yield* antigravity.connect({
              cwd: source.folder,
              configDir: source.configDir,
              onRequest: () =>
                Effect.fail(new AcpFailed({ reason: "Humanity only reads this session." })),
              onNotification: ({ method, params }) =>
                Effect.sync(() => {
                  if (method !== "session/update" || !isRecord(params)) return
                  if (params["sessionId"] !== source.sessionId) return
                  updates.push(params["update"])
                }),
            })
            yield* connection.request("session/load", {
              sessionId: source.sessionId,
              cwd: source.folder,
              mcpServers: [],
            })
            return updates
          }).pipe(Effect.scoped, Effect.timeout(READ_TIMEOUT), Effect.mapError(failedRead))

        const unsupported = (provider: AgentProvider) =>
          unavailable(`Humanity can't read ${provider}'s CLI sessions yet.`)

        const baseline = (source: CliSource) =>
          Effect.gen(function* () {
            switch (source.provider) {
              case "claude-code": {
                const file = yield* claudeFile(source)
                return { done: claudeCliLineCount(yield* claudeText(file)), file }
              }
              case "codex": {
                const { turns, file } = yield* codexTurns(source)
                return {
                  done: finishedCodexTurns(turns),
                  ...(file === undefined ? {} : { file }),
                }
              }
              case "antigravity":
                return { done: acpUserTurns(yield* acpUpdates(source)) }
              default:
                return yield* unsupported(source.provider)
            }
          })

        const read = (source: CliSource, cursor: CliCursor) =>
          Effect.gen(function* () {
            switch (source.provider) {
              case "claude-code": {
                const file = cursor.file ?? (yield* claudeFile(source))
                const found = claudeCliEntries(yield* claudeText(file), cursor.done)
                return { entries: found.entries, cursor: { done: found.done, file } }
              }
              case "codex": {
                const { turns, file } = yield* codexTurns(source)
                const found = codexCliEntries(turns, cursor.done)
                const watched = file ?? cursor.file
                return {
                  entries: found.entries,
                  cursor: { done: found.done, ...(watched === undefined ? {} : { file: watched }) },
                }
              }
              case "antigravity": {
                const found = acpCliEntries(yield* acpUpdates(source), cursor.done)
                return { entries: found.entries, cursor: { done: found.done } }
              }
              default:
                return yield* unsupported(source.provider)
            }
          })

        const changedAt = (file: string) =>
          fs.stat(file).pipe(
            Effect.map((info) => Option.getOrUndefined(info.mtime)?.getTime()),
            Effect.orElseSucceed(() => undefined),
          )

        return { baseline, read, changedAt }
      }),
    )

  static readonly layer = CliTranscripts.layerWith()
}
