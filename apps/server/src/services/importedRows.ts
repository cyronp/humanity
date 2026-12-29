import type { ChatMessage, SessionId, ToolCall } from "@humanity/contracts"
import { Option, Schema } from "effect"
import type { CliEntry } from "../agent/cliTranscript.ts"
import { humanText } from "../claude/transcript.ts"
import { decode, isRecord } from "../unknown.ts"

const TITLE = 80

const lines = (text: string): ReadonlyArray<string> =>
  text.split("\n").filter((line) => line.trim() !== "")

export const parsedLines = (
  text: string,
): { readonly values: ReadonlyArray<unknown>; readonly skipped: number } => {
  const values: Array<unknown> = []
  let skipped = 0
  for (const line of lines(text)) {
    try {
      const value: unknown = JSON.parse(line)
      if (isRecord(value)) values.push(value)
      else skipped += 1
    } catch {
      skipped += 1
    }
  }
  return { values, skipped }
}

export interface ConversationHead {
  readonly folder: string
  readonly title: string
}

const titleOf = (text: string) => (text.trim().split("\n")[0] ?? "").slice(0, TITLE)

/** Where a Claude Code conversation ran and what it was about, from the start of its file. */
export const claudeHead = (text: string): ConversationHead | undefined => {
  let folder: string | undefined
  let title = ""
  for (const value of parsedLines(text).values) {
    if (!isRecord(value)) continue
    if (folder === undefined && typeof value["cwd"] === "string") folder = value["cwd"]
    if (title !== "" || value["type"] !== "user" || value["isMeta"] === true) continue
    const message = value["message"]
    const content = isRecord(message) ? message["content"] : undefined
    const first = Array.isArray(content)
      ? content.find((block) => isRecord(block) && block["type"] === "text")
      : undefined
    const said = typeof content === "string" ? content : isRecord(first) ? first["text"] : undefined
    if (typeof said === "string") title = titleOf(humanText(said))
  }
  return folder === undefined ? undefined : { folder, title: title || "Claude Code conversation" }
}

const decodeCodexMeta = decode(
  Schema.Struct({
    type: Schema.Literal("session_meta"),
    payload: Schema.Struct({
      id: Schema.String,
      cwd: Schema.String,
      originator: Schema.optional(Schema.NullOr(Schema.String)),
      source: Schema.optional(Schema.Unknown),
    }),
  }),
)
const decodeCodexSaid = decode(
  Schema.Struct({
    type: Schema.Literal("event_msg"),
    payload: Schema.Struct({ type: Schema.Literal("user_message"), message: Schema.String }),
  }),
)

export const codexHead = (
  text: string,
): (ConversationHead & { readonly id: string }) | undefined => {
  let meta: { readonly id: string; readonly folder: string } | undefined
  let title = ""
  for (const value of parsedLines(text).values) {
    const start = Option.getOrUndefined(decodeCodexMeta(value))?.payload
    if (start !== undefined && meta === undefined) {
      // Humanity's own, and the ones an agent opened for itself, are not the human's to import.
      if (start.originator === "humanity" || isRecord(start.source)) return undefined
      meta = { id: start.id, folder: start.cwd }
    }
    const said = Option.getOrUndefined(decodeCodexSaid(value))?.payload.message
    if (title === "" && said !== undefined) title = titleOf(said)
  }
  return meta === undefined ? undefined : { ...meta, title: title || "Codex conversation" }
}

/** The messages and tool calls of a conversation, as a record. Nothing in it runs again. */
export const rowsOfEntries = (
  sessionId: SessionId,
  entries: ReadonlyArray<CliEntry>,
  fallbackTime: string,
): {
  readonly messages: ReadonlyArray<{ readonly message: ChatMessage; readonly raw: unknown }>
  readonly toolCalls: ReadonlyArray<ToolCall>
} => {
  const calls = new Map<string, ToolCall>()
  let time = fallbackTime
  const messages = entries.map(({ content, raw, at }, index) => {
    time = at ?? time
    if (content._tag === "assistant") {
      for (const block of content.blocks) {
        if (block._tag !== "tool_use") continue
        calls.set(block.toolUseId, {
          id: `${sessionId}:${block.toolUseId}`,
          sessionId,
          toolUseId: block.toolUseId,
          toolName: block.toolName,
          input: block.input,
          output: null,
          parentToolUseId: content.parentToolUseId,
          // It is over, whatever it was: only its answer below says it went well.
          status: "failed",
          startedAt: time,
          finishedAt: time,
        })
      }
    }
    if (content._tag === "tool_results") {
      for (const result of content.results) {
        const call = calls.get(result.toolUseId)
        if (call === undefined) continue
        calls.set(result.toolUseId, {
          ...call,
          output: result,
          status: result.isError ? "failed" : "succeeded",
          finishedAt: time,
        })
      }
    }
    const message: ChatMessage = {
      id: `${sessionId}:${index}`,
      sessionId,
      content,
      createdAt: time,
    }
    return { message, raw }
  })
  return { messages, toolCalls: [...calls.values()] }
}
