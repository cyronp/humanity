import { Option, Schema } from "effect"
import { MAX_RATIONALE_LENGTH, MemoryStatement } from "./Memory.ts"
import { SUGGEST_TOOL } from "./Policy.ts"

/** What an agent thinks is worth keeping. Only the human keeps it. */
export const KeepSuggestion = Schema.Struct({
  kind: Schema.Literals(["rule", "decision"]),
  statement: MemoryStatement,
  why: Schema.optional(
    Schema.NullOr(Schema.String.check(Schema.isMaxLength(MAX_RATIONALE_LENGTH))),
  ),
})
export type KeepSuggestion = typeof KeepSuggestion.Type

const decode = Schema.decodeUnknownOption(KeepSuggestion)

export const readSuggestion = (input: unknown): KeepSuggestion | undefined =>
  Option.getOrUndefined(decode(input))

export const suggestionIn = (toolName: string, input: unknown): KeepSuggestion | undefined =>
  toolName === SUGGEST_TOOL ? readSuggestion(input) : undefined

const SUGGESTED = /^Suggested as ([\w-]+)\./

export const formatSuggested = (memoryId: string): string =>
  `Suggested as ${memoryId}. The human sees it as a card here and decides whether to keep it, so don't repeat it or ask about it. Until they keep it, it is not a rule.`

/** The entry a suggestion became, read from what the tool answered. */
export const suggestedIdIn = (text: string): string | undefined => SUGGESTED.exec(text)?.[1]
