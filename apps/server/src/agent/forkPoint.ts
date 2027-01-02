import type { AgentProvider } from "@humanity/contracts"
import type { RawMessage } from "../db/SessionRepo.ts"
import { isRecord } from "../unknown.ts"

export type ForkPoint =
  { readonly _tag: "Native"; readonly at: string } | { readonly _tag: "Handoff" }

export const FORK_SEARCH_LIMIT = 500

export const claudeAnchor = (raw: unknown): string | undefined => {
  if (!isRecord(raw)) return undefined
  if (raw["type"] !== "assistant" && raw["type"] !== "user") return undefined
  if (raw["parent_tool_use_id"] !== null && raw["parent_tool_use_id"] !== undefined) {
    return undefined
  }
  const uuid = raw["uuid"]
  return typeof uuid === "string" && uuid !== "" ? uuid : undefined
}

export const codexAnchor = (raw: unknown): string | undefined => {
  if (!isRecord(raw) || raw["type"] !== "codex" || raw["method"] !== "turn/completed") {
    return undefined
  }
  const params = raw["params"]
  const turn = isRecord(params) ? params["turn"] : undefined
  const id = isRecord(turn) ? turn["id"] : undefined
  return typeof id === "string" && id !== "" ? id : undefined
}

export const acpAnchor = (raw: unknown): string | undefined => {
  if (!isRecord(raw) || raw["type"] !== "acp") return undefined
  const method = raw["method"]
  if (method !== "message" && method !== "thought" && method !== "turn/completed") {
    return undefined
  }
  const params = raw["params"]
  const id = isRecord(params) ? params["messageId"] : undefined
  return typeof id === "string" && id !== "" ? id : undefined
}

const anchorOf = (provider: AgentProvider, raw: unknown): string | undefined => {
  switch (provider) {
    case "claude-code":
      return claudeAnchor(raw)
    case "codex":
      return codexAnchor(raw)
    case "antigravity":
      return acpAnchor(raw)
    case "kiro":
    case "acp":
      return undefined
  }
}

/**
 * Strips a raw provider payload down to only the tiny anchor fields needed for
 * native fork/rewind resume, avoiding storing duplicated multi-kilobyte SDK blobs
 * in SQLite's messages.raw_json column.
 */
export const compactRawAnchor = (raw: unknown): unknown => {
  const claude = claudeAnchor(raw)
  if (claude !== undefined && isRecord(raw)) {
    return { type: raw["type"], uuid: claude, parent_tool_use_id: null }
  }
  const codex = codexAnchor(raw)
  if (codex !== undefined) {
    return { type: "codex", method: "turn/completed", params: { turn: { id: codex } } }
  }
  const acp = acpAnchor(raw)
  if (acp !== undefined && isRecord(raw)) {
    return { type: "acp", method: raw["method"], params: { messageId: acp } }
  }
  return undefined
}

export const forkPoint = (options: {
  readonly provider: AgentProvider
  readonly sdkSessionId: string | null
  readonly newestFirst: ReadonlyArray<RawMessage>
  readonly switchedSince: boolean
}): ForkPoint => {
  if (options.sdkSessionId === null || options.switchedSince) return { _tag: "Handoff" }
  for (const message of options.newestFirst) {
    if (message.role === "provider_switch") return { _tag: "Handoff" }
    const at = anchorOf(options.provider, message.raw)
    if (at !== undefined) return { _tag: "Native", at }
  }
  return { _tag: "Handoff" }
}
