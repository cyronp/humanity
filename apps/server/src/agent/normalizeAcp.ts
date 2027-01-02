import { calledTool, PATCH_TOOL, SHELL_TOOL } from "@humanity/contracts"
import { computeHunks, hunkHeader } from "@humanity/diff"
import { Option, Schema } from "effect"
import { fileURLToPath } from "node:url"
import { type ToolCallFields } from "../acp/protocol.ts"
import type { Normalized } from "./normalize.ts"
import type { PatchFile } from "./normalizeCodex.ts"
import { decode, isRecord } from "../unknown.ts"

export const ACP_READY = "humanity/ready"
export const ACP_TEXT_DELTA = "message/delta"
export const ACP_TEXT = "message"
export const ACP_THOUGHT_DELTA = "thought/delta"
export const ACP_THOUGHT = "thought"
export const ACP_TOOL_STARTED = "tool/started"
export const ACP_TOOL_COMPLETED = "tool/completed"
export const ACP_TURN_COMPLETED = "turn/completed"

export interface AcpEvent {
  readonly type: "acp"
  readonly method: string
  readonly params: unknown
}

export const acpEvent = (method: string, params: unknown): AcpEvent => ({
  type: "acp",
  method,
  params,
})

export interface NamedTool {
  readonly toolName: string
  readonly input: Record<string, unknown>
}

const stringOf = (record: Record<string, unknown>, keys: ReadonlyArray<string>) => {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === "string" && value !== "") return value
  }
  return undefined
}

const hunksText = (before: string, after: string): string =>
  computeHunks(before, after)
    .map((hunk) => [hunkHeader(hunk), ...hunk.lines].join("\n"))
    .join("\n")

export const acpPath = (path: string): string => {
  if (!path.startsWith("file://")) return path
  try {
    return fileURLToPath(path)
  } catch {
    const bare = path.slice("file://".length)
    try {
      return decodeURIComponent(bare)
    } catch {
      return bare
    }
  }
}

export const acpPatchFile = (
  path: string,
  before: string | null | undefined,
  after: string,
  deleted = false,
): PatchFile =>
  before === null || before === undefined
    ? { path, kind: "add", diff: after }
    : deleted && after === ""
      ? { path, kind: "delete", diff: before }
      : { path, kind: "update", diff: hunksText(before, after) }

export const acpPatchFiles = (call: ToolCallFields): Array<PatchFile> => {
  const files: Array<PatchFile> = []
  for (const part of call.content ?? []) {
    if (part.type !== "diff" || typeof part.path !== "string" || part.path === "") continue
    files.push(
      acpPatchFile(acpPath(part.path), part.oldText, part.newText ?? "", call.kind === "delete"),
    )
  }
  return files
}

export const acpToolCall = (call: ToolCallFields): NamedTool => {
  const raw = isRecord(call.rawInput) ? call.rawInput : {}
  const title = call.title ?? ""
  const located = call.locations?.[0]?.path
  const path = located === undefined ? undefined : acpPath(located)
  switch (call.kind) {
    case "execute": {
      const cwd = stringOf(raw, [
        "cwd",
        "workdir",
        "working_directory",
        "Cwd",
        "WorkingDirectory",
        "workingDir",
        "working_dir",
      ])
      const command =
        stringOf(raw, ["command", "cmd", "CommandLine", "commandLine", "command_line"]) ?? title
      return {
        toolName: SHELL_TOOL,
        input: {
          command,
          ...(cwd === undefined ? {} : { cwd }),
          ...(title === "" || title === command ? {} : { description: title }),
        },
      }
    }
    case "edit":
    case "delete":
    case "move": {
      const changes = acpPatchFiles(call)
      if (changes.length > 0) return { toolName: PATCH_TOOL, input: { changes } }
      break
    }
    case "read": {
      const readPath =
        path ??
        (() => {
          const fallback = stringOf(raw, [
            "Path",
            "path",
            "file_path",
            "AbsolutePath",
            "absolute_path",
            "TargetFile",
            "target_file",
          ])
          return fallback === undefined ? undefined : acpPath(fallback)
        })()
      if (readPath !== undefined) return { toolName: "Read", input: { file_path: readPath } }
      break
    }
    case "search": {
      const pattern =
        stringOf(raw, ["pattern", "Pattern", "query", "Query", "regex", "Regex"]) ?? title
      const searchPath =
        path ??
        (() => {
          const fallback = stringOf(raw, [
            "SearchPath",
            "search_path",
            "Path",
            "path",
            "DirectoryPath",
            "directory_path",
          ])
          return fallback === undefined ? undefined : acpPath(fallback)
        })()
      return {
        toolName: "Grep",
        input: { pattern, ...(searchPath === undefined ? {} : { path: searchPath }) },
      }
    }
    case "fetch": {
      const url = stringOf(raw, ["url", "Url", "URL", "uri", "Uri"])
      if (url !== undefined) return { toolName: "WebFetch", input: { url } }
      break
    }
    default:
      break
  }
  return {
    toolName: call.name ?? (title === "" ? "Tool" : title),
    input: {
      ...raw,
      ...(title === "" || call.name === null || call.name === undefined ? {} : { title }),
      ...(call.locations === null || call.locations === undefined || call.locations.length === 0
        ? {}
        : { paths: call.locations.map((location) => acpPath(location.path)) }),
    },
  }
}

export const acpToolOutput = (call: ToolCallFields): string => {
  const parts: Array<string> = []
  for (const part of call.content ?? []) {
    if (part.type !== "content" || part.content === null || part.content === undefined) continue
    const block = part.content
    if (typeof block.text === "string" && block.text !== "") {
      parts.push(block.text)
    } else if (
      block.type === "resource" &&
      block.resource !== null &&
      block.resource !== undefined
    ) {
      if (typeof block.resource.text === "string" && block.resource.text !== "") {
        parts.push(block.resource.text)
      } else {
        parts.push(`[resource: ${block.resource.uri}]`)
      }
    } else if (block.type === "resource_link" && typeof block.uri === "string") {
      parts.push(block.name ? `[${block.name} (${block.uri})]` : `[${block.uri}]`)
    } else if (block.type === "image" || block.type === "audio") {
      parts.push(block.mimeType ? `[${block.mimeType}]` : `[${block.type}]`)
    }
  }
  if (parts.length > 0) return parts.join("\n")
  if (typeof call.rawOutput === "string") return call.rawOutput
  if (call.rawOutput !== undefined && call.rawOutput !== null) {
    return JSON.stringify(call.rawOutput, null, 2)
  }
  return ""
}

const Event = Schema.Struct({
  type: Schema.Literal("acp"),
  method: Schema.String,
  params: Schema.Unknown,
})
const Ready = Schema.Struct({ sessionId: Schema.String, model: Schema.String })
const Text = Schema.Struct({ text: Schema.String })
const parent = Schema.optional(Schema.NullOr(Schema.String))
const ToolStarted = Schema.Struct({
  toolCallId: Schema.String,
  toolName: Schema.String,
  input: Schema.Record(Schema.String, Schema.Unknown),
  parent,
})
const ToolCompleted = Schema.Struct({
  toolCallId: Schema.String,
  content: Schema.String,
  isError: Schema.Boolean,
  parent,
})
const TurnCompleted = Schema.Struct({
  stopReason: Schema.String,
  error: Schema.NullOr(Schema.String),
  durationMs: Schema.Number,
  usage: Schema.NullOr(
    Schema.Struct({
      inputTokens: Schema.Number,
      outputTokens: Schema.Number,
      cachedReadTokens: Schema.Number,
      cachedWriteTokens: Schema.Number,
    }),
  ),
})
export type AcpTurnCompleted = typeof TurnCompleted.Type

const decodeEvent = decode(Event)
const decodeReady = decode(Ready)
const decodeText = decode(Text)
const decodeToolStarted = decode(ToolStarted)
const decodeToolCompleted = decode(ToolCompleted)
const decodeTurn = decode(TurnCompleted)

const skip: Normalized = { _tag: "Skip" }
const unreadable = (method: string): Normalized => ({ _tag: "Skip", unreadable: method })

export const normalizeAcpEvent = (raw: unknown): Normalized => {
  const event = decodeEvent(raw)
  if (Option.isNone(event)) {
    return {
      _tag: "Message",
      content: { _tag: "other", type: "unknown", subtype: null },
      unreadable: "event",
    }
  }
  const { method, params } = event.value

  switch (method) {
    case ACP_READY: {
      const ready = decodeReady(params)
      if (Option.isNone(ready)) return unreadable(method)
      return {
        _tag: "Message",
        content: {
          _tag: "system_init",
          model: ready.value.model,
          tools: [],
          skills: [],
          mcpServers: [],
        },
        sdkSessionId: ready.value.sessionId,
      }
    }
    case ACP_TEXT_DELTA: {
      const delta = decodeText(params)
      if (Option.isNone(delta)) return unreadable(method)
      return { _tag: "TextDelta", text: delta.value.text }
    }
    case ACP_THOUGHT_DELTA: {
      const delta = decodeText(params)
      if (Option.isNone(delta)) return unreadable(method)
      return delta.value.text !== "" ? { _tag: "ThinkingDelta", text: delta.value.text } : skip
    }
    case ACP_TEXT:
    case ACP_THOUGHT: {
      const said = decodeText(params)
      if (Option.isNone(said)) return unreadable(method)
      if (said.value.text.trim() === "") return skip
      const { text } = said.value
      return {
        _tag: "Message",
        content: {
          _tag: "assistant",
          blocks: [method === ACP_TEXT ? { _tag: "text", text } : { _tag: "thinking", text }],
          parentToolUseId: null,
        },
      }
    }
    case ACP_TOOL_STARTED: {
      const started = decodeToolStarted(params)
      if (Option.isNone(started)) return unreadable(method)
      const { toolCallId, toolName, input } = started.value
      return {
        _tag: "Message",
        content: {
          _tag: "assistant",
          blocks: [{ _tag: "tool_use", toolUseId: toolCallId, ...calledTool(toolName, input) }],
          parentToolUseId: started.value.parent ?? null,
        },
      }
    }
    case ACP_TOOL_COMPLETED: {
      const completed = decodeToolCompleted(params)
      if (Option.isNone(completed)) return unreadable(method)
      const { toolCallId, content, isError } = completed.value
      return {
        _tag: "Message",
        content: {
          _tag: "tool_results",
          results: [{ toolUseId: toolCallId, content, isError }],
          parentToolUseId: completed.value.parent ?? null,
        },
      }
    }
    case ACP_TURN_COMPLETED: {
      const completed = decodeTurn(params)
      if (Option.isNone(completed)) return unreadable(method)
      const { stopReason, error, durationMs, usage } = completed.value
      const failed = error !== null
      return {
        _tag: "Message",
        content: {
          _tag: "result",
          subtype: failed ? "failed" : stopReason === "end_turn" ? "success" : stopReason,
          isError: failed || (stopReason !== "end_turn" && stopReason !== "cancelled"),
          text: error,
          durationMs,
          numTurns: 1,
          costUsd: 0,
          usage: {
            inputTokens: usage?.inputTokens ?? 0,
            outputTokens: usage?.outputTokens ?? 0,
            cacheReadTokens: usage?.cachedReadTokens ?? 0,
            cacheCreationTokens: usage?.cachedWriteTokens ?? 0,
          },
        },
      }
    }
    default:
      return skip
  }
}
