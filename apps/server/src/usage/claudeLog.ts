import { Option, Schema } from "effect"
import { decode } from "../unknown.ts"
import { type CliUsageRow, isoTime } from "./cliUsageRow.ts"

export const CLAUDE_MARKERS: ReadonlyArray<string> = ['"usage"']

const HUMANITY_ENTRYPOINT = "sdk-ts"
const NO_MODEL = "<synthetic>"

const optionalText = Schema.optional(Schema.NullOr(Schema.String))
const optionalCount = Schema.optional(Schema.NullOr(Schema.Number))

const Line = Schema.Struct({
  type: Schema.Literal("assistant"),
  sessionId: Schema.String,
  timestamp: Schema.String,
  entrypoint: optionalText,
  cwd: optionalText,
  isSidechain: Schema.optional(Schema.NullOr(Schema.Boolean)),
  message: Schema.Struct({
    id: Schema.String,
    model: optionalText,
    stop_reason: optionalText,
    usage: Schema.Struct({
      input_tokens: Schema.Number,
      output_tokens: Schema.Number,
      cache_read_input_tokens: optionalCount,
      cache_creation_input_tokens: optionalCount,
    }),
  }),
})
const decodeLine = decode(Line)

export const ClaudeLogState = Schema.Struct({ folder: Schema.optional(Schema.String) })
export type ClaudeLogState = typeof ClaudeLogState.Type

export const claudeLogReader = (state: ClaudeLogState) => {
  let folder = state.folder
  return {
    state: (): ClaudeLogState => (folder === undefined ? {} : { folder }),
    read: (value: unknown): CliUsageRow | undefined => {
      const line = Option.getOrUndefined(decodeLine(value))
      if (line === undefined) return undefined
      folder ??= line.cwd ?? undefined
      const { message } = line
      const endedAt = isoTime(line.timestamp)
      if (
        line.entrypoint === HUMANITY_ENTRYPOINT ||
        message.model === NO_MODEL ||
        endedAt === undefined
      ) {
        return undefined
      }
      return {
        id: `claude-code:${message.id}`,
        provider: "claude-code",
        conversationId: line.sessionId,
        folder: folder ?? null,
        model: message.model ?? null,
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
        cacheCreationTokens: message.usage.cache_creation_input_tokens ?? 0,
        turns: message.stop_reason === "end_turn" && line.isSidechain !== true ? 1 : 0,
        endedAt,
      }
    },
  }
}
