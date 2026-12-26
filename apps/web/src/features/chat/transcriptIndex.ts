import {
  type ChatMessage,
  planIn,
  planText,
  type ToolCall,
  visualIn,
  visualText,
} from "@humanity/contracts"
import { toolPhase } from "./turns.ts"

export const TRANSCRIPT_FILTERS = ["all", "prompts", "edits", "errors"] as const
export type TranscriptFilter = (typeof TRANSCRIPT_FILTERS)[number]

export const FILTER_LABELS: Readonly<Record<TranscriptFilter, string>> = {
  all: "All",
  prompts: "User prompts",
  edits: "File edits",
  errors: "Errors",
}

export interface TranscriptEntry {
  readonly messageId: string
  readonly turn: number
  readonly kind: "prompt" | "reply" | "edit" | "tool" | "error"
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

export const transcriptEntries = (
  messages: ReadonlyArray<ChatMessage>,
  toolCalls: Readonly<Record<string, ToolCall>>,
): ReadonlyArray<TranscriptEntry> => {
  const entries: Array<TranscriptEntry> = []
  let turn = 0
  for (const message of messages) {
    const content = message.content
    switch (content._tag) {
      case "user":
        turn += 1
        entries.push({ messageId: message.id, turn, kind: "prompt", text: content.text })
        break
      case "assistant":
        if (content.parentToolUseId !== null) break
        for (const block of content.blocks) {
          if (block._tag === "text") {
            entries.push({ messageId: message.id, turn, kind: "reply", text: block.text })
          } else if (block._tag === "tool_use") {
            const visual = visualIn(block.toolName, block.input)
            const plan = planIn(block.toolName, block.input)
            const shown =
              visual !== undefined
                ? visualText(visual)
                : plan === undefined
                  ? undefined
                  : planText(plan)
            if (shown !== undefined) {
              entries.push({ messageId: message.id, turn, kind: "reply", text: shown })
              continue
            }
            const call = toolCalls[block.toolUseId]
            const text = `${block.toolName} ${pathOf(block.input)}`.trim()
            const failed = call?.status === "failed" || call?.status === "denied"
            entries.push({
              messageId: message.id,
              turn,
              kind: failed ? "error" : toolPhase(block.toolName).kind === "edit" ? "edit" : "tool",
              text: failed ? `${text} ${call.status}` : text,
            })
            if (failed && toolPhase(block.toolName).kind === "edit") {
              entries.push({ messageId: message.id, turn, kind: "edit", text })
            }
          }
        }
        break
      case "notice":
        if (content.level === "error") {
          entries.push({ messageId: message.id, turn, kind: "error", text: content.text })
        }
        break
      case "result":
        if (content.isError) {
          entries.push({
            messageId: message.id,
            turn,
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

const matchesFilter = (entry: TranscriptEntry, filter: TranscriptFilter) => {
  switch (filter) {
    case "all":
      return true
    case "prompts":
      return entry.kind === "prompt"
    case "edits":
      return entry.kind === "edit"
    case "errors":
      return entry.kind === "error"
  }
}

export const searchTranscript = (
  entries: ReadonlyArray<TranscriptEntry>,
  query: string,
  filter: TranscriptFilter,
): ReadonlyArray<TranscriptEntry> => {
  const needle = query.trim().toLowerCase()
  if (needle === "" && filter === "all") return []
  const seen = new Set<string>()
  const hits: Array<TranscriptEntry> = []
  for (const entry of entries) {
    if (!matchesFilter(entry, filter)) continue
    if (needle !== "" && !entry.text.toLowerCase().includes(needle)) continue
    if (seen.has(entry.messageId)) continue
    seen.add(entry.messageId)
    hits.push(entry)
  }
  return hits
}

export const filterCounts = (
  entries: ReadonlyArray<TranscriptEntry>,
  query: string,
): Readonly<Record<TranscriptFilter, number>> => ({
  all: searchTranscript(entries, query, "all").length,
  prompts: searchTranscript(entries, query, "prompts").length,
  edits: searchTranscript(entries, query, "edits").length,
  errors: searchTranscript(entries, query, "errors").length,
})

export interface OutlineTurn {
  readonly messageId: string
  readonly turn: number
  readonly title: string
  readonly edits: number
  readonly errors: number
}

export const transcriptOutline = (
  entries: ReadonlyArray<TranscriptEntry>,
): ReadonlyArray<OutlineTurn> => {
  const turns: Array<OutlineTurn> = []
  for (const entry of entries) {
    if (entry.kind === "prompt") {
      const line = entry.text.trim().split(/\r?\n/, 1)[0] ?? ""
      turns.push({
        messageId: entry.messageId,
        turn: entry.turn,
        title: line.length > 80 ? `${line.slice(0, 79)}…` : line || "(attachments only)",
        edits: 0,
        errors: 0,
      })
      continue
    }
    const current = turns.at(-1)
    if (current === undefined || current.turn !== entry.turn) continue
    turns[turns.length - 1] = {
      ...current,
      edits: current.edits + (entry.kind === "edit" ? 1 : 0),
      errors: current.errors + (entry.kind === "error" ? 1 : 0),
    }
  }
  return turns
}

export const stepHit = (count: number, current: number, direction: 1 | -1): number =>
  count === 0 ? -1 : (((current + direction) % count) + count) % count
