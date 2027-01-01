import {
  type ChatMessage,
  isFromHuman,
  planIn,
  planText,
  replacePattern,
  splitReply,
  type ToolCall,
  visualIn,
  visualText,
} from "@humanity/contracts"
import { transcriptItems } from "./turns.ts"

export interface TranscriptEntry {
  readonly messageId: string
  readonly toolUseId?: string
  readonly inTrace?: boolean
  readonly kind: "prompt" | "reply" | "tool" | "error"
  readonly text: string
}

const pathOf = (input: unknown): string => {
  if (typeof input !== "object" || input === null) return ""
  const record = input as Record<string, unknown>
  for (const key of ["file_path", "path", "notebook_path"]) {
    const value = record[key]
    if (typeof value === "string") return value
  }
  const files = record["files"]
  if (Array.isArray(files)) {
    return files
      .map((file: unknown) =>
        typeof file === "object" &&
        file !== null &&
        typeof (file as { path?: unknown }).path === "string"
          ? (file as { path: string }).path
          : "",
      )
      .filter((path) => path !== "")
      .join(" ")
  }
  const command = record["command"]
  return typeof command === "string" ? command : ""
}

// Match the readable label across inline formatting. Keep code contents literal.
const readableReply = (markdown: string) =>
  markdown.replace(
    /(`{1,3})([^`]+)\1|\[([^\]\n]+)\]\([^)\n]*\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g,
    (
      _all,
      _ticks,
      code: string | undefined,
      label: string | undefined,
      bold: string | undefined,
      italic: string,
    ) => code ?? label ?? bold ?? italic,
  )

export const transcriptEntries = (
  messages: ReadonlyArray<ChatMessage>,
  toolCalls: Readonly<Record<string, ToolCall>>,
): ReadonlyArray<TranscriptEntry> => {
  const entries: Array<TranscriptEntry> = []
  // The transcript folds everything before the last ordinary tool call into the trace.
  const work = new Set(
    transcriptItems(messages).flatMap((item) => {
      if (item._tag !== "turn") return []
      return splitReply(
        item.messages.flatMap(({ content }) =>
          content._tag === "assistant" && content.parentToolUseId === null ? content.blocks : [],
        ),
      ).work
    }),
  )
  for (const message of messages) {
    const content = message.content
    switch (content._tag) {
      case "user":
        if (isFromHuman(content))
          entries.push({ messageId: message.id, kind: "prompt", text: content.text })
        break
      case "assistant":
        if (content.parentToolUseId !== null) break
        for (const block of content.blocks) {
          if (block._tag === "text") {
            entries.push({
              messageId: message.id,
              kind: "reply",
              text: readableReply(block.text),
              inTrace: work.has(block),
            })
          } else if (block._tag === "tool_use") {
            const visual = visualIn(block.toolName, block.input)
            const plan = planIn(block.toolName, block.input)
            const shown =
              visual !== undefined
                ? visualText(visual)
                : plan === undefined
                  ? undefined
                  : readableReply(planText(plan))
            if (shown !== undefined) {
              entries.push({
                messageId: message.id,
                toolUseId: block.toolUseId,
                kind: "reply",
                text: shown,
              })
              continue
            }
            const call = toolCalls[block.toolUseId]
            const text = `${block.toolName} ${pathOf(block.input)}`.trim()
            const failed = call?.status === "failed" || call?.status === "denied"
            entries.push({
              messageId: message.id,
              toolUseId: block.toolUseId,
              inTrace: true,
              kind: failed ? "error" : "tool",
              text: failed ? `${text} ${call.status}` : text,
            })
          }
        }
        break
      case "notice":
        if (content.level === "error") {
          entries.push({ messageId: message.id, kind: "error", text: content.text })
        }
        break
      case "result":
        if (content.isError) {
          entries.push({
            messageId: message.id,
            kind: "error",
            text: content.text ?? content.subtype,
          })
        }
        break
      default:
        break
    }
  }
  return entries
}

export interface TranscriptHit extends TranscriptEntry {
  readonly start: number
  readonly end: number
}

export interface TranscriptFind {
  readonly pattern: RegExp
  readonly hits: ReadonlyArray<TranscriptHit>
  readonly current: number
}

export const findPattern = (query: string): RegExp | undefined =>
  query.trim() === ""
    ? undefined
    : replacePattern({ query, caseSensitive: false, wholeWord: false, regex: false })

export const transcriptResults = (
  entries: ReadonlyArray<TranscriptEntry>,
  pattern: RegExp | undefined,
): ReadonlyArray<TranscriptHit> => {
  if (!pattern) return []
  const hits: TranscriptHit[] = []
  for (const entry of entries) {
    for (const match of entry.text.matchAll(pattern)) {
      hits.push({ ...entry, start: match.index, end: match.index + match[0].length })
    }
  }
  return hits
}

export const stepHit = (count: number, current: number, direction: 1 | -1): number => {
  if (count === 0) return -1
  if (current < 0) return direction === 1 ? 0 : count - 1
  return (current + direction + count) % count
}
