import { Option, Schema } from "effect"
import { decode } from "../unknown.ts"
import { type CliUsageRow, isoTime } from "./cliUsageRow.ts"

export const CODEX_MARKERS: ReadonlyArray<string> = [
  '"session_meta"',
  '"turn_context"',
  '"token_count"',
]

const HUMANITY_ORIGINATOR = "humanity"
const FORK_COPY_MS = 1_000

const optionalText = Schema.optional(Schema.NullOr(Schema.String))

const Tokens = Schema.Struct({
  input_tokens: Schema.Number,
  cached_input_tokens: Schema.optional(Schema.Number),
  cache_write_input_tokens: Schema.optional(Schema.Number),
  output_tokens: Schema.Number,
  total_tokens: Schema.Number,
})

const decodeMeta = decode(
  Schema.Struct({
    type: Schema.Literal("session_meta"),
    timestamp: Schema.String,
    payload: Schema.Struct({
      id: Schema.String,
      session_id: optionalText,
      cwd: optionalText,
      originator: optionalText,
      forked_from_id: optionalText,
      source: Schema.optional(Schema.Unknown),
    }),
  }),
)
const decodeTurn = decode(
  Schema.Struct({
    type: Schema.Literal("turn_context"),
    payload: Schema.Struct({ model: optionalText, turn_id: optionalText }),
  }),
)
const decodeCount = decode(
  Schema.Struct({
    type: Schema.Literal("event_msg"),
    timestamp: Schema.String,
    payload: Schema.Struct({
      type: Schema.Literal("token_count"),
      info: Schema.Struct({ total_token_usage: Tokens, last_token_usage: Tokens }),
    }),
  }),
)

export const CodexLogState = Schema.Struct({
  id: Schema.optional(Schema.String),
  conversationId: Schema.optional(Schema.String),
  folder: Schema.optional(Schema.String),
  humanity: Schema.optional(Schema.Boolean),
  subagent: Schema.optional(Schema.Boolean),
  copiedUntil: Schema.optional(Schema.Number),
  model: Schema.optional(Schema.String),
  turn: Schema.optional(Schema.String),
  countedTurn: Schema.optional(Schema.String),
  total: Schema.optional(Schema.Number),
})
export type CodexLogState = typeof CodexLogState.Type

export const codexLogReader = (initial: CodexLogState) => {
  let state = initial

  const start = (line: unknown): void => {
    const meta = Option.getOrUndefined(decodeMeta(line))
    if (meta === undefined || state.id !== undefined) return
    const { payload } = meta
    state = {
      ...state,
      id: payload.id,
      conversationId: payload.session_id ?? payload.id,
      humanity: payload.originator === HUMANITY_ORIGINATOR,
      subagent: typeof payload.source === "object" && payload.source !== null,
      ...(payload.cwd == null ? {} : { folder: payload.cwd }),
      ...(payload.forked_from_id == null
        ? {}
        : { copiedUntil: Date.parse(meta.timestamp) + FORK_COPY_MS }),
    }
  }

  return {
    state: (): CodexLogState => state,
    read: (value: unknown): CliUsageRow | undefined => {
      const count = Option.getOrUndefined(decodeCount(value))
      if (count === undefined) {
        const turn = Option.getOrUndefined(decodeTurn(value))
        if (turn === undefined) start(value)
        else {
          state = {
            ...state,
            ...(turn.payload.model == null ? {} : { model: turn.payload.model }),
            ...(turn.payload.turn_id == null ? {} : { turn: turn.payload.turn_id }),
          }
        }
        return undefined
      }

      const { total_token_usage: total, last_token_usage: last } = count.payload.info
      const { id, humanity, copiedUntil } = state
      const repeated = total.total_tokens === state.total
      state = { ...state, total: total.total_tokens }
      const endedAt = isoTime(count.timestamp)
      if (
        repeated ||
        endedAt === undefined ||
        humanity === true ||
        id === undefined ||
        (copiedUntil !== undefined && Date.parse(endedAt) <= copiedUntil)
      ) {
        return undefined
      }
      const newTurn = state.subagent !== true && state.turn !== state.countedTurn
      if (newTurn && state.turn !== undefined) state = { ...state, countedTurn: state.turn }
      const cached = last.cached_input_tokens ?? 0
      return {
        id: `codex:${id}:${endedAt}:${total.total_tokens}`,
        provider: "codex",
        conversationId: state.conversationId ?? id,
        folder: state.folder ?? null,
        model: state.model ?? null,
        inputTokens: Math.max(0, last.input_tokens - cached),
        outputTokens: last.output_tokens,
        cacheReadTokens: cached,
        cacheCreationTokens: last.cache_write_input_tokens ?? 0,
        turns: newTurn ? 1 : 0,
        endedAt,
      }
    },
  }
}
