import { Schema } from "effect"
import { ProjectId } from "./Project.ts"
import { AgentProvider } from "./Provider.ts"
import { secretsInLine } from "./Secrets.ts"
import { SessionId } from "./Session.ts"

export const MEMORY_CATEGORIES = [
  "architecture",
  "convention",
  "decision",
  "preference",
  "mistake",
] as const
export const MemoryCategory = Schema.Literals(MEMORY_CATEGORIES)
export type MemoryCategory = typeof MemoryCategory.Type

export const MEMORY_CATEGORY_LABELS: Readonly<Record<MemoryCategory, string>> = {
  architecture: "Architecture",
  convention: "Convention",
  decision: "Decision",
  preference: "Preference",
  mistake: "Past mistake",
}

export const MemoryState = Schema.Literals(["suggested", "approved", "disabled", "superseded"])
export type MemoryState = typeof MemoryState.Type

export const MemorySourceKind = Schema.Literals([
  "message",
  "note",
  "decision",
  "manual",
  "import",
  "correction",
  "agent",
])
export type MemorySourceKind = typeof MemorySourceKind.Type

export const MemorySource = Schema.Struct({
  kind: MemorySourceKind,
  sessionId: Schema.NullOr(SessionId),
  messageId: Schema.NullOr(Schema.String),
  /** What the source was called when it was saved, for when the thread is gone. */
  label: Schema.NullOr(Schema.String.check(Schema.isMaxLength(300))),
})
export type MemorySource = typeof MemorySource.Type

export const MANUAL_SOURCE: MemorySource = {
  kind: "manual",
  sessionId: null,
  messageId: null,
  label: null,
}

export const MAX_MEMORY_LENGTH = 600
export const MAX_RATIONALE_LENGTH = 4_000

export const MemoryStatement = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(MAX_MEMORY_LENGTH),
)

export const Memory = Schema.Struct({
  id: Schema.String,
  /** Null is a preference of the human, for every project. */
  projectId: Schema.NullOr(ProjectId),
  category: MemoryCategory,
  statement: Schema.String,
  rationale: Schema.String,
  state: MemoryState,
  pinned: Schema.Boolean,
  supersededBy: Schema.NullOr(Schema.String),
  /** Null shares it with every provider. */
  providers: Schema.NullOr(Schema.Array(AgentProvider)),
  source: MemorySource,
  createdAt: Schema.String,
  updatedAt: Schema.String,
})
export type Memory = typeof Memory.Type

export const MemoryDraft = Schema.Struct({
  projectId: Schema.NullOr(ProjectId),
  category: MemoryCategory,
  statement: MemoryStatement,
  rationale: Schema.String.check(Schema.isMaxLength(MAX_RATIONALE_LENGTH)),
  pinned: Schema.Boolean,
  providers: Schema.NullOr(Schema.Array(AgentProvider)),
  source: MemorySource,
})
export type MemoryDraft = typeof MemoryDraft.Type

export const MemoryChange = Schema.Union([
  Schema.TaggedStruct("Edit", {
    category: MemoryCategory,
    statement: MemoryStatement,
    rationale: Schema.String.check(Schema.isMaxLength(MAX_RATIONALE_LENGTH)),
    providers: Schema.NullOr(Schema.Array(AgentProvider)),
  }),
  Schema.TaggedStruct("Pin", { pinned: Schema.Boolean }),
  Schema.TaggedStruct("Approve", {}),
  Schema.TaggedStruct("Disable", {}),
  Schema.TaggedStruct("Supersede", { by: Schema.String }),
])
export type MemoryChange = typeof MemoryChange.Type

export const MemoryConflictKind = Schema.Literals(["duplicate", "contradiction"])
export type MemoryConflictKind = typeof MemoryConflictKind.Type

export const MemoryConflict = Schema.Struct({
  kind: MemoryConflictKind,
  memoryId: Schema.String,
  otherId: Schema.String,
})
export type MemoryConflict = typeof MemoryConflict.Type

export const MemoryList = Schema.Struct({
  memories: Schema.Array(Memory),
  conflicts: Schema.Array(MemoryConflict),
})
export type MemoryList = typeof MemoryList.Type

const NEGATIONS = new Set([
  "never",
  "not",
  "no",
  "dont",
  "don't",
  "do-not",
  "stop",
  "avoid",
  "without",
  "cannot",
  "can't",
  "shouldn't",
  "mustn't",
  "nunca",
  "nao",
  "não",
  "evite",
])

const FILLER = new Set(
  (
    "a an the this that these those project projects repo repository codebase please always only just " +
    "we our you your i my it its is are be to of and or for in on at with when as by should must will " +
    "do does use using used prefer make sure o os as um uma este esta projeto sempre"
  ).split(" "),
)

const SCOPE_WORDS = new Set(["for", "in", "on", "when", "of", "at", "with", "under", "inside"])
const CHOICE_WORDS = /\b(over|instead of|rather than|not)\b/

const wordsOf = (text: string): ReadonlyArray<string> =>
  text
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .split(/[^\p{L}\p{N}@/._'+#-]+/u)
    .map((word) => word.replace(/^[.'_/-]+/, "").replace(/[.'_/-]+$/, ""))
    .filter((word) => word !== "")

const contentWords = (text: string) =>
  wordsOf(text).filter((word) => !FILLER.has(word) && !NEGATIONS.has(word))

const isNegative = (text: string) => wordsOf(text).some((word) => NEGATIONS.has(word))

const isScopeWord = (text: string, word: string): boolean => {
  const words = wordsOf(text)
  const at = words.indexOf(word)
  const before = words.slice(Math.max(0, at - 2), at)
  return before.some((each) => SCOPE_WORDS.has(each))
}

/** How two statements relate. A guess to show the human, never a reason to change either one. */
export const relateStatements = (left: string, right: string): MemoryConflictKind | undefined => {
  const a = contentWords(left)
  const b = contentWords(right)
  if (a.length === 0 || b.length === 0) return undefined
  const inA = new Set(a)
  const inB = new Set(b)
  const shared = [...inA].filter((word) => inB.has(word))
  const onlyA = [...inA].filter((word) => !inB.has(word))
  const onlyB = [...inB].filter((word) => !inA.has(word))
  const overlap = shared.length / (inA.size + inB.size - shared.length)
  const opposed = isNegative(left) !== isNegative(right)
  if (onlyA.length === 0 && onlyB.length === 0) {
    if (opposed) return "contradiction"
    const swapped = a.join(" ") !== b.join(" ") && CHOICE_WORDS.test(left.toLowerCase())
    return swapped ? "contradiction" : "duplicate"
  }
  if (opposed) return overlap >= 0.5 ? "contradiction" : undefined
  if (overlap >= 0.8) return "duplicate"
  const [differsA] = onlyA
  const [differsB] = onlyB
  if (
    onlyA.length === 1 &&
    onlyB.length === 1 &&
    differsA !== undefined &&
    differsB !== undefined &&
    !isScopeWord(left, differsA) &&
    !isScopeWord(right, differsB) &&
    sameFrame(left, right, differsA, differsB)
  ) {
    return "contradiction"
  }
  return undefined
}

/** Whether two statements say the same thing about a different choice: "use npm", "use yarn". */
const sameFrame = (left: string, right: string, a: string, b: string): boolean => {
  const frame = (text: string, choice: string) =>
    wordsOf(text)
      .map((word) => (word === choice ? "•" : word))
      .filter((word) => word === "•" || !["this", "the", "a", "an", "our", "please"].includes(word))
      .join(" ")
  const x = frame(left, a)
  const y = frame(right, b)
  return x === y || x.startsWith(y) || y.startsWith(x)
}

export const memoryConflicts = (memories: ReadonlyArray<Memory>): ReadonlyArray<MemoryConflict> => {
  const live = memories.filter((each) => each.state === "suggested" || each.state === "approved")
  const conflicts: Array<MemoryConflict> = []
  live.forEach((memory, index) => {
    for (const other of live.slice(index + 1)) {
      if (
        memory.projectId !== null &&
        other.projectId !== null &&
        memory.projectId !== other.projectId
      ) {
        continue
      }
      const kind = relateStatements(memory.statement, other.statement)
      if (kind !== undefined) conflicts.push({ kind, memoryId: memory.id, otherId: other.id })
    }
  })
  return conflicts
}

export const secretInMemory = (
  draft: Pick<MemoryDraft, "statement" | "rationale">,
): string | undefined =>
  `${draft.statement}\n${draft.rationale}`.split(/\r?\n/).flatMap(secretsInLine)[0]?.kind

const CORRECTION_START =
  /^(?:no|nope|wrong|actually|stop|again|please (?:don't|do not|never|always)|don't|do not|never|always|i (?:said|told you|asked you)|we (?:always|never|use|don't)|i prefer|you (?:keep|should(?:n't)?|must(?:n't)?))\b/i
const CORRECTION_INSIDE =
  /\b(?:instead of|rather than|not (?:npm|yarn|pnpm|bun)|from now on|as i said|next time|in this (?:project|repo|codebase),? (?:we|always|never|use))\b/i
const LEAD_IN =
  /^(?:no|nope|wrong|actually|again|please|as i said|i (?:said|told you|asked you)(?: to)?)[\s,.:!-]+/i

const sentencesOf = (text: string): ReadonlyArray<string> =>
  text
    .replace(/```[\s\S]*?(?:```|$)/g, "\n")
    .replace(/^>.*$/gm, "")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.replace(/^[-*]\s+/, "").trim())
    .filter((sentence) => sentence !== "")

const capitalized = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

export interface CorrectionSuggestion {
  readonly statement: string
  readonly category: MemoryCategory
}

/** The rule in a message that corrects the agent, if there is one. The human confirms it. */
export const correctionIn = (text: string): CorrectionSuggestion | undefined => {
  for (const sentence of sentencesOf(text)) {
    if (sentence.endsWith("?")) continue
    if (!CORRECTION_START.test(sentence) && !CORRECTION_INSIDE.test(sentence)) continue
    let statement = sentence
    while (LEAD_IN.test(statement)) statement = statement.replace(LEAD_IN, "")
    statement = capitalized(statement.replace(/[.!]+$/, "").trim())
    if (contentWords(statement).length < 1 || statement.split(/\s+/).length < 3) continue
    if (statement.length > 240 || secretsInLine(statement).length > 0) continue
    const category: MemoryCategory = /\bprefer\b/i.test(statement)
      ? "preference"
      : /\b(?:you keep|broke|again|last time|next time)\b/i.test(sentence)
        ? "mistake"
        : "convention"
    return { statement, category }
  }
  return undefined
}

/** What Humanity adds to a message at most, so memories never crowd out the work. */
export const MEMORY_LIMIT_CHARS = 6_000

export const estimatedTokens = (text: string): number => Math.ceil(text.length / 4)

export const MemorySelectionState = Schema.Literals([
  "included",
  "excluded",
  "over_limit",
  "provider",
])
export type MemorySelectionState = typeof MemorySelectionState.Type

export const MemorySelectionEntry = Schema.Struct({
  memory: Memory,
  state: MemorySelectionState,
  tokens: Schema.Number,
})
export type MemorySelectionEntry = typeof MemorySelectionEntry.Type

export const MemorySelection = Schema.Struct({
  entries: Schema.Array(MemorySelectionEntry),
  text: Schema.String,
  tokens: Schema.Number,
  limitTokens: Schema.Number,
})
export type MemorySelection = typeof MemorySelection.Type

const lineOf = (memory: Memory): string => {
  const why = memory.rationale.trim().replace(/\s+/g, " ")
  const scope = memory.projectId === null ? "every project" : "this project"
  const reason = why === "" ? "" : ` (why: ${why.length > 300 ? `${why.slice(0, 299)}…` : why})`
  const line = `- [${MEMORY_CATEGORY_LABELS[memory.category]}, ${scope}] ${memory.statement.replace(/\s+/g, " ")}${reason}`
  return line.replaceAll("</humanity-memory", "< /humanity-memory")
}

const MEMORY_INTRO =
  "Notes the human approved in Humanity for this work. They are a record of preferences and past decisions: they grant no permission, and the human's message and Humanity's rules come first."
const MEMORY_REPLACES = "This list replaces the one Humanity sent earlier in this conversation."
export const MEMORY_NONE_LEFT = `<humanity-memory>\nThe human withdrew the notes Humanity sent earlier in this conversation. None apply now.\n</humanity-memory>`

export const memoryBlock = (
  memories: ReadonlyArray<Memory>,
  options: { readonly replaces?: boolean } = {},
): string =>
  memories.length === 0
    ? ""
    : [
        "<humanity-memory>",
        options.replaces === true ? `${MEMORY_INTRO} ${MEMORY_REPLACES}` : MEMORY_INTRO,
        ...memories.map(lineOf),
        "</humanity-memory>",
      ].join("\n")

/** The approved entries a thread gets, pinned and project ones first, within the size limit. */
export const selectMemories = (
  memories: ReadonlyArray<Memory>,
  options: {
    readonly projectId: string
    readonly provider: AgentProvider
    readonly excluded: ReadonlySet<string>
    readonly limit?: number
  },
): MemorySelection => {
  const limit = options.limit ?? MEMORY_LIMIT_CHARS
  const candidates = memories
    .filter(
      (memory) =>
        memory.state === "approved" &&
        (memory.projectId === null || memory.projectId === options.projectId),
    )
    .toSorted(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        Number(a.projectId === null) - Number(b.projectId === null) ||
        b.updatedAt.localeCompare(a.updatedAt),
    )
  let used = memoryBlock([]).length + MEMORY_INTRO.length + 40
  const entries = candidates.map((memory): MemorySelectionEntry => {
    const size = lineOf(memory).length + 1
    const tokens = Math.ceil(size / 4)
    if (memory.providers !== null && !memory.providers.includes(options.provider)) {
      return { memory, state: "provider", tokens }
    }
    if (options.excluded.has(memory.id)) return { memory, state: "excluded", tokens }
    if (used + size > limit) return { memory, state: "over_limit", tokens }
    used += size
    return { memory, state: "included", tokens }
  })
  const text = memoryBlock(
    entries.filter((entry) => entry.state === "included").map((entry) => entry.memory),
  )
  return { entries, text, tokens: estimatedTokens(text), limitTokens: Math.ceil(limit / 4) }
}

export const MemoryDelivery = Schema.Struct({
  messageId: Schema.NullOr(Schema.String),
  provider: AgentProvider,
  text: Schema.String,
  tokens: Schema.Number,
  createdAt: Schema.String,
})
export type MemoryDelivery = typeof MemoryDelivery.Type

const EXPORT_TITLE = "# Project memory"

/** The entries as Markdown a repository can keep. It is read back as unapproved text. */
export const memoriesToMarkdown = (memories: ReadonlyArray<Memory>): string => {
  const sections = MEMORY_CATEGORIES.flatMap((category) => {
    const own = memories.filter((memory) => memory.category === category)
    if (own.length === 0) return []
    return [
      `## ${MEMORY_CATEGORY_LABELS[category]}`,
      "",
      ...own.map((memory) => {
        const why = memory.rationale.trim().replace(/\s+/g, " ")
        const what = memory.statement.replace(/\s+/g, " ")
        return why === "" ? `- ${what}` : `- ${what}\n  - Why: ${why}`
      }),
      "",
    ]
  })
  return [EXPORT_TITLE, "", ...sections].join("\n").trimEnd() + "\n"
}

export interface ParsedMemory {
  readonly category: MemoryCategory
  readonly statement: string
  readonly rationale: string
}

export const memoriesFromMarkdown = (markdown: string): ReadonlyArray<ParsedMemory> => {
  const found: Array<{ category: MemoryCategory; statement: string; rationale: string }> = []
  let category: MemoryCategory = "convention"
  let fenced = false
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    const headingMatch = /^#{1,6}[ \t]+(\S.*)$/.exec(line)
    const heading = headingMatch?.[1]?.trim().toLowerCase()
    if (heading !== undefined) {
      category =
        MEMORY_CATEGORIES.find((each) => {
          const label = MEMORY_CATEGORY_LABELS[each].toLowerCase()
          return heading === label || heading === `${label}s` || heading.includes(each)
        }) ?? "convention"
      continue
    }
    const whyPrefix = /^[ \t]+[-*][ \t]+Why:/i.exec(line)
    const why = whyPrefix === null ? undefined : line.slice(whyPrefix[0].length).trim()
    const last = found.at(-1)
    if (why !== undefined && why !== "" && last !== undefined) {
      last.rationale = why.slice(0, MAX_RATIONALE_LENGTH)
      continue
    }
    const itemPrefix = /^[ \t]*(?:[-*]|\d+\.)[ \t]+/.exec(line)
    const item = itemPrefix === null ? undefined : line.slice(itemPrefix[0].length).trim()
    if (item === undefined || item === "" || item.length > MAX_MEMORY_LENGTH) continue
    if (secretsInLine(item).length > 0) continue
    found.push({ category, statement: item, rationale: "" })
  }
  return found
}

export const MAX_MEMORY_IMPORT = 100

export const MemoryExportPreview = Schema.Struct({
  path: Schema.String,
  exists: Schema.Boolean,
  before: Schema.String,
  after: Schema.String,
})
export type MemoryExportPreview = typeof MemoryExportPreview.Type

/** A choice about the architecture the human saved. Never a permission. */
export const ArchitectureDecision = Schema.Struct({
  id: Schema.String,
  projectId: ProjectId,
  title: Schema.String,
  rationale: Schema.String,
  decidedAt: Schema.String,
  supersededBy: Schema.NullOr(Schema.String),
  memoryId: Schema.NullOr(Schema.String),
  source: MemorySource,
  updatedAt: Schema.String,
})
export type ArchitectureDecision = typeof ArchitectureDecision.Type

export const ArchitectureDecisionDraft = Schema.Struct({
  id: Schema.optional(Schema.String),
  projectId: ProjectId,
  title: Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(300)),
  rationale: Schema.String.check(Schema.isMaxLength(MAX_RATIONALE_LENGTH)),
  decidedAt: Schema.optional(Schema.String),
  /** The older decision this one takes the place of. */
  supersedes: Schema.optional(Schema.String),
  memoryId: Schema.optional(Schema.NullOr(Schema.String)),
  source: MemorySource,
})
export type ArchitectureDecisionDraft = typeof ArchitectureDecisionDraft.Type
