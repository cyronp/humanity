import { Schema } from "effect"
import { maskCommandSecrets } from "./Secrets.ts"
import { SessionId } from "./Session.ts"
import { TerminalOwner } from "./Terminal.ts"

export const MAX_COMMAND_LENGTH = 2_000

export const COMMAND_HISTORY_KEPT = 5_000

export const MAX_COMMAND_HISTORY_PAGE = 200

export const keptCommandLine = (raw: string): string | undefined => {
  if (raw === "" || /^\s/.test(raw)) return undefined
  const line = raw.trim()
  if (line === "") return undefined
  const masked = maskCommandSecrets(line)
  return masked.length > MAX_COMMAND_LENGTH ? `${masked.slice(0, MAX_COMMAND_LENGTH)}…` : masked
}

export const CommandHistoryQuery = Schema.Struct({
  owner: TerminalOwner,
  query: Schema.String,
  limit: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_COMMAND_HISTORY_PAGE })),
  ),
})
export type CommandHistoryQuery = typeof CommandHistoryQuery.Type

export const CommandHistoryEntry = Schema.Struct({
  command: Schema.String,
  runs: Schema.Number,
  lastRunAt: Schema.String,
  lastExitCode: Schema.NullOr(Schema.Number),
  cwd: Schema.String,
  sessionId: Schema.NullOr(SessionId),
  sessionTitle: Schema.NullOr(Schema.String),
})
export type CommandHistoryEntry = typeof CommandHistoryEntry.Type
