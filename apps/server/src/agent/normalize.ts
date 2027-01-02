import {
  type AssistantBlock,
  calledTool,
  type MessageContent,
  type ToolResult,
} from "@humanity/contracts"
import { Option, Schema } from "effect"
import { decode } from "../unknown.ts"
import { type TasksChange, tasksChangeOf } from "./runningTasks.ts"

const InitMessage = Schema.Struct({
  type: Schema.Literal("system"),
  subtype: Schema.Literal("init"),
  session_id: Schema.String,
  model: Schema.String,
  tools: Schema.Array(Schema.String),
  skills: Schema.optional(Schema.Array(Schema.String)),
  mcp_servers: Schema.optional(
    Schema.Array(Schema.Struct({ name: Schema.String, status: Schema.String })),
  ),
})

const AssistantMessage = Schema.Struct({
  type: Schema.Literal("assistant"),
  message: Schema.Struct({
    content: Schema.Array(Schema.Unknown),
    model: Schema.optional(Schema.NullOr(Schema.String)),
  }),
  parent_tool_use_id: Schema.optional(Schema.NullOr(Schema.String)),
})

const UserMessage = Schema.Struct({
  type: Schema.Literal("user"),
  message: Schema.Struct({
    content: Schema.Union([Schema.String, Schema.Array(Schema.Unknown)]),
  }),
  parent_tool_use_id: Schema.optional(Schema.NullOr(Schema.String)),
  tool_use_result: Schema.optional(Schema.Unknown),
})

const Usage = Schema.Struct({
  input_tokens: Schema.optional(Schema.NullOr(Schema.Number)),
  output_tokens: Schema.optional(Schema.NullOr(Schema.Number)),
  cache_read_input_tokens: Schema.optional(Schema.NullOr(Schema.Number)),
  cache_creation_input_tokens: Schema.optional(Schema.NullOr(Schema.Number)),
})

const ResultMessage = Schema.Struct({
  type: Schema.Literal("result"),
  subtype: Schema.String,
  is_error: Schema.optional(Schema.Boolean),
  result: Schema.optional(Schema.String),
  duration_ms: Schema.optional(Schema.Number),
  num_turns: Schema.optional(Schema.Number),
  total_cost_usd: Schema.optional(Schema.Number),
  usage: Schema.optional(Usage),
  errors: Schema.optional(Schema.Array(Schema.String)),
})

const TextDeltaEvent = Schema.Struct({
  type: Schema.Literal("stream_event"),
  parent_tool_use_id: Schema.optional(Schema.NullOr(Schema.String)),
  event: Schema.Struct({
    type: Schema.Literal("content_block_delta"),
    delta: Schema.Struct({ type: Schema.Literal("text_delta"), text: Schema.String }),
  }),
})

const ThinkingDeltaEvent = Schema.Struct({
  type: Schema.Literal("stream_event"),
  parent_tool_use_id: Schema.optional(Schema.NullOr(Schema.String)),
  event: Schema.Struct({
    type: Schema.Literal("content_block_delta"),
    delta: Schema.Struct({ type: Schema.Literal("thinking_delta"), thinking: Schema.String }),
  }),
})

const RateLimitEvent = Schema.Struct({
  type: Schema.Literal("rate_limit_event"),
  rate_limit_info: Schema.Struct({
    status: Schema.Literals(["allowed", "allowed_warning", "rejected"]),
    rateLimitType: Schema.optional(Schema.String),
    utilization: Schema.optional(Schema.Number),
    resetsAt: Schema.optional(Schema.Number),
  }),
})

const SuggestionMessage = Schema.Struct({
  type: Schema.Literal("prompt_suggestion"),
  suggestion: Schema.String,
})

const CompactBoundaryMessage = Schema.Struct({
  type: Schema.Literal("system"),
  subtype: Schema.Literal("compact_boundary"),
})

const ApiRetryMessage = Schema.Struct({
  type: Schema.Literal("system"),
  subtype: Schema.Literal("api_retry"),
  attempt: Schema.Number,
  max_retries: Schema.Number,
  retry_delay_ms: Schema.Number,
  usage_limit: Schema.optional(
    Schema.Struct({
      resets_at: Schema.Number,
    }),
  ),
})

const SessionWritesLostMessage = Schema.Struct({
  type: Schema.Literal("system"),
  subtype: Schema.Literal("session_writes_lost"),
  error_code: Schema.String,
})

const ModelRefusalFallbackMessage = Schema.Struct({
  type: Schema.Literal("system"),
  subtype: Schema.Literal("model_refusal_fallback"),
  fallback_model: Schema.optional(Schema.String),
  content: Schema.optional(Schema.String),
})

const ModelRefusalNoFallbackMessage = Schema.Struct({
  type: Schema.Literal("system"),
  subtype: Schema.Literal("model_refusal_no_fallback"),
  content: Schema.optional(Schema.String),
})

const AnyMessage = Schema.Struct({
  type: Schema.String,
  subtype: Schema.optional(Schema.String),
})

const TextContent = Schema.Struct({ type: Schema.Literal("text"), text: Schema.String })
const ThinkingContent = Schema.Struct({
  type: Schema.Literal("thinking"),
  thinking: Schema.String,
})
const ToolUseContent = Schema.Struct({
  type: Schema.Literal("tool_use"),
  id: Schema.String,
  name: Schema.String,
  input: Schema.Unknown,
})
const ToolResultContent = Schema.Struct({
  type: Schema.Literal("tool_result"),
  tool_use_id: Schema.String,
  content: Schema.optional(
    Schema.NullOr(Schema.Union([Schema.String, Schema.Array(Schema.Unknown)])),
  ),
  is_error: Schema.optional(Schema.NullOr(Schema.Boolean)),
})
const TypedBlock = Schema.Struct({ type: Schema.String })
const ToolReference = Schema.Struct({
  type: Schema.Literal("tool_reference"),
  tool_name: Schema.String,
})

const decodeInit = decode(InitMessage)
const NO_MODEL = "<synthetic>"

const decodeAssistant = decode(AssistantMessage)
const decodeUser = decode(UserMessage)
const decodeResult = decode(ResultMessage)
const decodeEnd = decode(
  Schema.Struct({
    type: Schema.Literal("result"),
    subtype: Schema.optional(Schema.Unknown),
    is_error: Schema.optional(Schema.Unknown),
    result: Schema.optional(Schema.Unknown),
  }),
)

// A turn's end is never skipped: without it the thread would look busy for good.
const resultOf = (raw: unknown) =>
  Option.orElse(decodeResult(raw), () =>
    Option.map(decodeEnd(raw), ({ subtype, is_error, result }): typeof ResultMessage.Type => ({
      type: "result",
      subtype: typeof subtype === "string" ? subtype : "success",
      is_error: is_error === true,
      ...(typeof result === "string" ? { result } : {}),
    })),
  )
const decodeDelta = decode(TextDeltaEvent)
const decodeThinkingDelta = decode(ThinkingDeltaEvent)
const decodeRateLimit = decode(RateLimitEvent)
const decodeSuggestion = decode(SuggestionMessage)
const decodeCompactBoundary = decode(CompactBoundaryMessage)
const decodeApiRetry = decode(ApiRetryMessage)
const decodeSessionWritesLost = decode(SessionWritesLostMessage)
const decodeModelRefusalFallback = decode(ModelRefusalFallbackMessage)
const decodeModelRefusalNoFallback = decode(ModelRefusalNoFallbackMessage)
const decodeAny = decode(AnyMessage)
const decodeText = decode(TextContent)
const decodeThinking = decode(ThinkingContent)
const decodeToolUse = decode(ToolUseContent)
const decodeToolResult = decode(ToolResultContent)
const decodeTyped = decode(TypedBlock)
const decodeReference = decode(ToolReference)

export type Normalized =
  | {
      readonly _tag: "Message"
      readonly content: MessageContent
      readonly sdkSessionId?: string
      readonly model?: string
      readonly structuredResult?: unknown
      /** What the agent sent that Humanity does not understand. */
      readonly unreadable?: string
    }
  | { readonly _tag: "TextDelta"; readonly text: string }
  | { readonly _tag: "ThinkingDelta"; readonly text: string }
  | { readonly _tag: "ToolOutputDelta"; readonly toolUseId: string; readonly text: string }
  | {
      readonly _tag: "RateLimit"
      readonly status: "allowed" | "allowed_warning" | "rejected"
      readonly rateLimitType?: string | undefined
      readonly utilization?: number | undefined
      readonly resetsAt?: string | undefined
    }
  | { readonly _tag: "Tasks"; readonly change: TasksChange }
  | { readonly _tag: "Suggestion"; readonly text: string }
  | { readonly _tag: "Skip"; readonly unreadable?: string }

const message = (content: MessageContent, extra: Partial<Normalized> = {}): Normalized =>
  ({ _tag: "Message", content, ...extra }) as Normalized

const assistantBlocks = (content: ReadonlyArray<unknown>): Array<AssistantBlock> =>
  content.flatMap((block): Array<AssistantBlock> => {
    const text = decodeText(block)
    if (Option.isSome(text)) return [{ _tag: "text", text: text.value.text }]
    const thinking = decodeThinking(block)
    if (Option.isSome(thinking)) return [{ _tag: "thinking", text: thinking.value.thinking }]
    const toolUse = decodeToolUse(block)
    if (Option.isSome(toolUse)) {
      return [
        {
          _tag: "tool_use",
          toolUseId: toolUse.value.id,
          ...calledTool(toolUse.value.name, toolUse.value.input),
        },
      ]
    }
    return []
  })

export const toolResultText = (content: string | ReadonlyArray<unknown> | undefined): string => {
  if (content === undefined) return ""
  if (typeof content === "string") return content
  return content
    .map((block) => {
      const text = decodeText(block)
      if (Option.isSome(text)) return text.value.text
      const reference = decodeReference(block)
      if (Option.isSome(reference)) return reference.value.tool_name
      const typed = decodeTyped(block)
      return Option.isSome(typed) ? `[${typed.value.type}]` : ""
    })
    .filter((part) => part !== "")
    .join("\n")
}

const toolResults = (content: ReadonlyArray<unknown>): Array<ToolResult> =>
  content.flatMap((block): Array<ToolResult> => {
    const result = decodeToolResult(block)
    if (Option.isNone(result)) return []
    return [
      {
        toolUseId: result.value.tool_use_id,
        content: toolResultText(result.value.content ?? undefined),
        isError: result.value.is_error === true,
      },
    ]
  })

const formatRetryDelay = (ms: number): string | undefined => {
  if (!Number.isFinite(ms) || ms < 1_000) return undefined
  const seconds = Math.round(ms / 1_000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  return remainder === 0 ? `${hours}h` : `${hours}h ${remainder}m`
}

const writesLostReason = (errorCode: string): string => {
  switch (errorCode) {
    case "ENOSPC":
      return "disk full"
    case "EDQUOT":
      return "disk quota exceeded"
    default:
      return errorCode
  }
}

export const normalizeSdkMessage = (raw: unknown): Normalized => {
  const delta = decodeDelta(raw)
  if (Option.isSome(delta)) {
    return (delta.value.parent_tool_use_id ?? null) === null
      ? { _tag: "TextDelta", text: delta.value.event.delta.text }
      : { _tag: "Skip" }
  }

  const thinkingDelta = decodeThinkingDelta(raw)
  if (Option.isSome(thinkingDelta)) {
    return (thinkingDelta.value.parent_tool_use_id ?? null) === null &&
      thinkingDelta.value.event.delta.thinking !== ""
      ? { _tag: "ThinkingDelta", text: thinkingDelta.value.event.delta.thinking }
      : { _tag: "Skip" }
  }

  const rateLimit = decodeRateLimit(raw)
  if (Option.isSome(rateLimit)) {
    const info = rateLimit.value.rate_limit_info
    const resetsAt =
      info.resetsAt === undefined
        ? undefined
        : new Date(info.resetsAt < 1e12 ? info.resetsAt * 1000 : info.resetsAt).toISOString()
    return {
      _tag: "RateLimit",
      status: info.status,
      ...(info.rateLimitType === undefined ? {} : { rateLimitType: info.rateLimitType }),
      ...(info.utilization === undefined ? {} : { utilization: info.utilization }),
      ...(resetsAt === undefined ? {} : { resetsAt }),
    }
  }

  const suggestion = decodeSuggestion(raw)
  if (Option.isSome(suggestion)) {
    const text = suggestion.value.suggestion.trim()
    return text === "" ? { _tag: "Skip" } : { _tag: "Suggestion", text }
  }

  const init = decodeInit(raw)
  if (Option.isSome(init)) {
    return message(
      {
        _tag: "system_init",
        model: init.value.model,
        tools: init.value.tools,
        skills: init.value.skills ?? [],
        mcpServers: init.value.mcp_servers ?? [],
      },
      { sdkSessionId: init.value.session_id },
    )
  }

  const assistant = decodeAssistant(raw)
  if (Option.isSome(assistant)) {
    const { content, model } = assistant.value.message
    const parentToolUseId = assistant.value.parent_tool_use_id ?? null
    return message(
      { _tag: "assistant", blocks: assistantBlocks(content), parentToolUseId },
      parentToolUseId === null && model != null && model !== NO_MODEL ? { model } : {},
    )
  }

  const user = decodeUser(raw)
  if (Option.isSome(user)) {
    const content = user.value.message.content
    const results = typeof content === "string" ? [] : toolResults(content)
    if (results.length === 0) {
      return message({ _tag: "other", type: "user", subtype: null })
    }
    return message(
      {
        _tag: "tool_results",
        results,
        parentToolUseId: user.value.parent_tool_use_id ?? null,
      },
      results.length === 1 && user.value.tool_use_result !== undefined
        ? { structuredResult: user.value.tool_use_result }
        : {},
    )
  }

  const result = resultOf(raw)
  if (Option.isSome(result)) {
    const value = result.value
    const usage = value.usage
    const content: MessageContent = {
      _tag: "result",
      subtype: value.subtype,
      isError: value.is_error === true || value.subtype !== "success",
      text:
        value.result ?? (value.errors && value.errors.length > 0 ? value.errors.join("\n") : null),
      durationMs: value.duration_ms ?? 0,
      numTurns: value.num_turns ?? 0,
      costUsd: value.total_cost_usd ?? 0,
      usage: {
        inputTokens: usage?.input_tokens ?? 0,
        outputTokens: usage?.output_tokens ?? 0,
        cacheReadTokens: usage?.cache_read_input_tokens ?? 0,
        cacheCreationTokens: usage?.cache_creation_input_tokens ?? 0,
      },
    }
    return message(content, Option.isNone(decodeResult(raw)) ? { unreadable: "result" } : {})
  }

  const tasks = tasksChangeOf(raw)
  if (tasks !== undefined) return { _tag: "Tasks", change: tasks }

  const compact = decodeCompactBoundary(raw)
  if (Option.isSome(compact)) {
    return message({
      _tag: "notice",
      level: "info",
      text: "Claude Code compacted the conversation to free context.",
    })
  }

  const retry = decodeApiRetry(raw)
  if (Option.isSome(retry)) {
    const delay = formatRetryDelay(retry.value.retry_delay_ms)
    const text =
      retry.value.usage_limit !== undefined
        ? delay === undefined
          ? "Claude Code hit a usage limit and is waiting to retry."
          : `Claude Code hit a usage limit and will retry in ${delay}.`
        : delay === undefined
          ? `Claude Code hit a temporary error and is retrying (${retry.value.attempt}/${retry.value.max_retries}).`
          : `Claude Code hit a temporary error and will retry in ${delay} (${retry.value.attempt}/${retry.value.max_retries}).`
    return message({ _tag: "notice", level: "warning", text })
  }

  const writesLost = decodeSessionWritesLost(raw)
  if (Option.isSome(writesLost)) {
    return message({
      _tag: "notice",
      level: "warning",
      text: `Claude Code could not save part of this session (${writesLostReason(writesLost.value.error_code)}). Resuming it later may miss recent turns.`,
    })
  }

  const refusalFallback = decodeModelRefusalFallback(raw)
  if (Option.isSome(refusalFallback)) {
    const trimmed = refusalFallback.value.content?.trim() ?? ""
    const fallbackModel = refusalFallback.value.fallback_model?.trim()
    return message({
      _tag: "notice",
      level: "info",
      text:
        trimmed !== ""
          ? trimmed
          : fallbackModel !== undefined && fallbackModel !== ""
            ? `Claude Code switched to ${fallbackModel} to continue.`
            : "Claude Code switched models to continue.",
    })
  }

  const refusalNoFallback = decodeModelRefusalNoFallback(raw)
  if (Option.isSome(refusalNoFallback)) {
    const trimmed = refusalNoFallback.value.content?.trim() ?? ""
    return message({
      _tag: "notice",
      level: "warning",
      text: trimmed !== "" ? trimmed : "Claude Code refused this request.",
    })
  }

  const any = decodeAny(raw)
  if (Option.isSome(any)) {
    if (any.value.type === "stream_event") return { _tag: "Skip" }
    const { type, subtype } = any.value
    return message(
      { _tag: "other", type, subtype: subtype ?? null },
      type === "assistant" || type === "user" || subtype === "init" ? { unreadable: type } : {},
    )
  }
  return message({ _tag: "other", type: "unknown", subtype: null }, { unreadable: "message" })
}
