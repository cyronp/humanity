import {
  type AgentProvider,
  type ArchitectureDecision,
  type Bookmark,
  MAX_MEMORY_LENGTH,
  type Memory,
  PROVIDER_NAMES,
} from "@humanity/contracts"

export const KEEP_KINDS = ["rule", "decision", "bookmark"] as const
export type KeepKind = (typeof KEEP_KINDS)[number]

export const KEEP_LABELS: Readonly<Record<KeepKind, string>> = {
  rule: "Rule",
  decision: "Decision",
  bookmark: "Bookmark",
}

export const KEEP_LIMITS: Readonly<Record<KeepKind, number>> = {
  rule: MAX_MEMORY_LENGTH,
  decision: 300,
  bookmark: 200,
}

/** What is saved about this app's threads, as the marks in the chat read it. */
export interface Saved {
  readonly memories: ReadonlyArray<Memory>
  readonly decisions: ReadonlyArray<ArchitectureDecision>
  readonly bookmarks: ReadonlyArray<Bookmark>
}

export const NOTHING_SAVED: Saved = { memories: [], decisions: [], bookmarks: [] }

export type Kept =
  | { readonly kind: "suggested"; readonly memory: Memory }
  | { readonly kind: "rule"; readonly memory: Memory }
  | { readonly kind: "decision"; readonly decision: ArchitectureDecision }
  | { readonly kind: "bookmark"; readonly bookmark: Bookmark }

/** What was kept from each message. A rule that belongs to a decision shows as the decision. */
export const keptByMessage = ({
  memories,
  decisions,
  bookmarks,
}: Saved): ReadonlyMap<string, ReadonlyArray<Kept>> => {
  const found = new Map<string, Array<Kept>>()
  const add = (messageId: string | null, kept: Kept) => {
    if (messageId === null) return
    const own = found.get(messageId)
    if (own === undefined) found.set(messageId, [kept])
    else own.push(kept)
  }
  const linked = new Set(decisions.map((decision) => decision.memoryId))
  for (const memory of memories) {
    if (memory.state === "suggested") add(memory.source.messageId, { kind: "suggested", memory })
    if (memory.state === "approved" && !linked.has(memory.id)) {
      add(memory.source.messageId, { kind: "rule", memory })
    }
  }
  for (const decision of decisions) {
    if (decision.supersededBy === null) {
      add(decision.source.messageId, { kind: "decision", decision })
    }
  }
  for (const bookmark of bookmarks) {
    if (bookmark.kind === "message") add(bookmark.targetId, { kind: "bookmark", bookmark })
  }
  return found
}

/** What became of an agent's suggestion. Undefined once the human turned it down. */
export const keptFrom = (memoryId: string, saved: Saved): Kept | undefined => {
  const memory = saved.memories.find((each) => each.id === memoryId)
  if (memory?.state === "suggested") return { kind: "suggested", memory }
  const decision = saved.decisions.find((each) => each.memoryId === memoryId)
  if (decision !== undefined) return { kind: "decision", decision }
  return memory?.state === "approved" ? { kind: "rule", memory } : undefined
}

/** The part of a message that is selected, or all of it when the selection is elsewhere. */
export const selectedIn = (text: string, selection: string): string => {
  const picked = selection.trim()
  const flat = (value: string) => value.replace(/\s+/g, " ")
  return picked !== "" && flat(text).includes(flat(picked)) ? picked : text
}

export const agentsLabel = (
  chosen: ReadonlySet<AgentProvider>,
  all: ReadonlyArray<AgentProvider>,
): string => {
  const names = all.filter((each) => chosen.has(each)).map((each) => PROVIDER_NAMES[each])
  if (names.length === all.length) return "every agent"
  if (names.length === 0) return "no agent"
  if (names.length <= 2) return names.join(" and ")
  return `${names.length} agents`
}

/** The day of a date where the human is, as a date field wants it. */
export const dayOf = (iso: string): string => {
  const date = new Date(iso)
  const two = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}
