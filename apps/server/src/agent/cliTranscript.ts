import { calledTool, type MessageContent, SessionId } from "@humanity/contracts"
import { Option, Schema } from "effect"
import { ToolCallFields } from "../acp/protocol.ts"
import { importTranscript } from "../claude/transcript.ts"
import type { ShellKind } from "../terminal/shells.ts"
import { decode, isRecord } from "../unknown.ts"
import { acpToolCall, acpToolOutput } from "./normalizeAcp.ts"
import { codexEvent, normalizeCodexEvent } from "./normalizeCodex.ts"

export interface CliEntry {
  readonly content: MessageContent
  readonly raw: unknown
  readonly at: string | undefined
}

export interface CliRead {
  readonly entries: ReadonlyArray<CliEntry>
  readonly done: number
}

const parseLine = (line: string): unknown => {
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}

export const claudeCliEntries = (text: string, done: number): CliRead => {
  const lines = text.split("\n")
  const complete = lines.length - 1
  if (complete <= done) return { entries: [], done: Math.min(done, complete) }
  const fresh = lines
    .slice(done, complete)
    .map(parseLine)
    .filter((entry) => entry !== undefined)
  const transcript = importTranscript(SessionId.make("cli"), fresh, "")
  return {
    entries: transcript.messages.map(({ message, raw }) => ({
      content: message.content,
      raw,
      at: message.createdAt === "" ? undefined : message.createdAt,
    })),
    done: complete,
  }
}

export const claudeCliLineCount = (text: string): number => text.split("\n").length - 1

const CodexTurn = Schema.Struct({
  id: Schema.String,
  status: Schema.String,
  items: Schema.Array(Schema.Unknown),
})
const CodexUserItem = Schema.Struct({
  type: Schema.Literal("userMessage"),
  content: Schema.Array(Schema.Unknown),
})
const CodexInput = Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) })
const CodexItemTime = Schema.Struct({ startedAtMs: Schema.optional(Schema.NullOr(Schema.Number)) })

const decodeCodexTurn = decode(CodexTurn)
const decodeCodexUser = decode(CodexUserItem)
const decodeCodexInput = decode(CodexInput)
const decodeCodexTime = decode(CodexItemTime)

const codexUserText = (content: ReadonlyArray<unknown>): string => {
  const parts: Array<string> = []
  let images = 0
  for (const raw of content) {
    const input = Option.getOrUndefined(decodeCodexInput(raw))
    if (input === undefined) continue
    if (input.type === "text" && input.text !== undefined && input.text.trim() !== "") {
      parts.push(input.text.trim())
    } else if (input.type === "image" || input.type === "localImage") {
      images += 1
    }
  }
  if (images > 0) parts.push(images === 1 ? "[1 image]" : `[${images} images]`)
  return parts.join("\n\n")
}

const codexItemTime = (item: unknown): string | undefined => {
  const ms = Option.getOrUndefined(decodeCodexTime(item))?.startedAtMs
  return ms === undefined || ms === null ? undefined : new Date(ms).toISOString()
}

export const finishedCodexTurns = (turns: ReadonlyArray<unknown>): number => {
  let finished = 0
  for (const raw of turns) {
    const turn = Option.getOrUndefined(decodeCodexTurn(raw))
    if (turn === undefined || turn.status === "inProgress") break
    finished += 1
  }
  return finished
}

export const codexCliEntries = (turns: ReadonlyArray<unknown>, done: number): CliRead => {
  const entries: Array<CliEntry> = []
  const finished = finishedCodexTurns(turns)
  for (const raw of turns.slice(done, finished)) {
    const turn = Option.getOrUndefined(decodeCodexTurn(raw))
    if (turn === undefined) continue
    for (const item of turn.items) {
      const at = codexItemTime(item)
      const user = Option.getOrUndefined(decodeCodexUser(item))
      if (user !== undefined) {
        const text = codexUserText(user.content)
        if (text !== "") entries.push({ content: { _tag: "user", text }, raw: item, at })
        continue
      }
      for (const method of ["item/started", "item/completed"]) {
        const event = codexEvent(method, { item })
        const normalized = normalizeCodexEvent(event)
        if (normalized._tag === "Message")
          entries.push({ content: normalized.content, raw: event, at })
      }
    }
  }
  return { entries, done: Math.max(done, finished) }
}

const ChunkText = Schema.Struct({
  content: Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) }),
})
const decodeChunkText = decode(ChunkText)
const decodeToolFields = decode(ToolCallFields)

const chunkText = (update: unknown): string =>
  Option.getOrUndefined(decodeChunkText(update))?.content.text ?? ""

const mergeToolCall = (
  known: ToolCallFields | undefined,
  update: ToolCallFields,
): ToolCallFields => {
  if (known === undefined) return update
  const merged: Record<string, unknown> = { ...known }
  for (const [key, value] of Object.entries(update)) {
    if (value !== undefined && value !== null) merged[key] = value
  }
  return merged as unknown as ToolCallFields
}

type AcpSlot =
  | { readonly _tag: "entry"; readonly entry: CliEntry }
  | { readonly _tag: "call"; readonly id: string }

export const acpUserTurns = (updates: ReadonlyArray<unknown>): number => {
  let turns = 0
  let previous: string | undefined
  for (const update of updates) {
    const kind = isRecord(update) ? update["sessionUpdate"] : undefined
    if (kind === "user_message_chunk" && previous !== "user_message_chunk") turns += 1
    if (typeof kind === "string") previous = kind
  }
  return turns
}

export const acpCliEntries = (updates: ReadonlyArray<unknown>, done: number): CliRead => {
  const slots: Array<AcpSlot> = []
  const calls = new Map<string, ToolCallFields>()
  let turns = 0
  let kind: string | undefined
  let text = ""

  const flush = () => {
    if (text === "" || turns <= done) {
      text = ""
      return
    }
    const content: MessageContent | undefined =
      kind === "user_message_chunk"
        ? { _tag: "user", text: text.trim() }
        : kind === "agent_message_chunk"
          ? { _tag: "assistant", blocks: [{ _tag: "text", text }], parentToolUseId: null }
          : kind === "agent_thought_chunk"
            ? { _tag: "assistant", blocks: [{ _tag: "thinking", text }], parentToolUseId: null }
            : undefined
    if (content !== undefined)
      slots.push({ _tag: "entry", entry: { content, raw: { text }, at: undefined } })
    text = ""
  }

  for (const update of updates) {
    if (!isRecord(update)) continue
    const next = update["sessionUpdate"]
    if (typeof next !== "string") continue
    if (next !== kind) flush()
    if (next === "user_message_chunk" && kind !== "user_message_chunk") turns += 1
    kind = next
    if (
      next === "user_message_chunk" ||
      next === "agent_message_chunk" ||
      next === "agent_thought_chunk"
    ) {
      text += chunkText(update)
      continue
    }
    if ((next === "tool_call" || next === "tool_call_update") && turns > done) {
      const call = Option.getOrUndefined(decodeToolFields(update))
      if (call === undefined) continue
      if (!calls.has(call.toolCallId)) slots.push({ _tag: "call", id: call.toolCallId })
      calls.set(call.toolCallId, mergeToolCall(calls.get(call.toolCallId), call))
    }
  }
  flush()

  const entries: Array<CliEntry> = []
  for (const slot of slots) {
    if (slot._tag === "entry") {
      if (slot.entry.content._tag !== "user" || slot.entry.content.text !== "") {
        entries.push(slot.entry)
      }
      continue
    }
    const call = calls.get(slot.id)
    if (call === undefined) continue
    const named = acpToolCall(call)
    entries.push({
      content: {
        _tag: "assistant",
        blocks: [
          {
            _tag: "tool_use",
            toolUseId: call.toolCallId,
            ...calledTool(named.toolName, named.input),
          },
        ],
        parentToolUseId: null,
      },
      raw: call,
      at: undefined,
    })
    if (call.status === "completed" || call.status === "failed") {
      entries.push({
        content: {
          _tag: "tool_results",
          results: [
            {
              toolUseId: call.toolCallId,
              content: acpToolOutput(call),
              isError: call.status === "failed",
            },
          ],
          parentToolUseId: null,
        },
        raw: call,
        at: undefined,
      })
    }
  }
  return { entries, done: Math.max(done, turns) }
}

const PLAIN_WORD = /^[A-Za-z0-9_+=:,./\\-]+$/
const POSIX_PLAIN_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/

const powershellWord = (word: string) =>
  PLAIN_WORD.test(word) ? word : `'${word.replaceAll("'", "''")}'`
const posixWord = (word: string) =>
  POSIX_PLAIN_WORD.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`
const cmdWord = (word: string) => (/[\s&|<>^(),;=]/.test(word) ? `"${word}"` : word)

export const cliCommandLine = (
  shell: ShellKind,
  executable: string,
  args: ReadonlyArray<string>,
): string | undefined => {
  const words = [executable, ...args]
  switch (shell) {
    case "pwsh":
    case "powershell": {
      const [first = "", ...rest] = words.map(powershellWord)
      return [first.startsWith("'") ? `& ${first}` : first, ...rest].join(" ")
    }
    case "cmd":
      return words.some((word) => word.includes('"') || word.includes("%"))
        ? undefined
        : words.map(cmdWord).join(" ")
    case "bash":
    case "zsh":
    case "fish":
    case "sh":
      return words.map(posixWord).join(" ")
    case "wsl":
      return undefined
  }
}
