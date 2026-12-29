import {
  formatSuggested,
  type KeepSuggestion,
  MAX_MEMORY_LENGTH,
  type Memory,
  readSuggestion,
  SUGGEST_TOOL_NAME,
} from "@humanity/contracts"
import { Effect } from "effect"
import type { ToolText } from "../terminal/agentTools.ts"

export const SUGGEST_TOOL_DEFINITION = {
  name: SUGGEST_TOOL_NAME,
  title: "Suggest something to keep",
  description:
    "Shows the human a card in your reply with one rule or decision worth keeping for later threads of this project. They keep it, change it or let it go; you only suggest. Use it when they ask you to remember something, when they correct you on something that will come up again, or when the two of you settle a choice about the project that a later thread needs to know. Never for what the code, its docs or its history already say, for the task at hand, or for a guess. One card for one thing, and seldom more than one in a turn.",
  inputSchema: {
    type: "object",
    properties: {
      kind: {
        type: "string",
        enum: ["rule", "decision"],
        description:
          "`rule` for how to work here, such as a command, a convention or a preference; `decision` for a choice about the project and its reason.",
      },
      statement: {
        type: "string",
        maxLength: MAX_MEMORY_LENGTH,
        description:
          "One short sentence that stands on its own, in the human's language, such as `Use npm for every script`.",
      },
      why: {
        type: "string",
        description: "The reason, in a sentence, if there is one. Always for a decision.",
      },
    },
    required: ["kind", "statement"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  _meta: { "anthropic/alwaysLoad": true },
}

export const makeSuggestTool =
  <E extends { readonly message: string }>(
    suggest: (suggestion: KeepSuggestion) => Effect.Effect<Memory, E>,
  ) =>
  (args: unknown): Effect.Effect<ToolText> => {
    const suggestion = readSuggestion(args)
    if (suggestion === undefined) {
      return Effect.succeed({
        text: `Nothing was suggested: pass \`kind\` (rule or decision) and \`statement\`, one sentence of at most ${MAX_MEMORY_LENGTH} characters.`,
        isError: true,
      })
    }
    return suggest(suggestion).pipe(
      Effect.match({
        onSuccess: (memory) => ({ text: formatSuggested(memory.id), isError: false }),
        onFailure: (failed) => ({
          text: `Nothing was suggested. ${failed.message}`,
          isError: true,
        }),
      }),
    )
  }
