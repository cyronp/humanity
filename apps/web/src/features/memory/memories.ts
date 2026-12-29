import {
  MAX_MEMORY_LENGTH,
  type Memory,
  MEMORY_CATEGORY_LABELS,
  type MemoryConflict,
  type MemoryConflictKind,
  relateStatements,
} from "@humanity/contracts"

/** The first words of a message as a statement to edit: short, on one line, without code. */
export const statementFrom = (text: string): string => {
  const plain = text
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (plain.length <= MAX_MEMORY_LENGTH) return plain
  const cut = plain.slice(0, MAX_MEMORY_LENGTH - 1)
  const end = cut.lastIndexOf(" ")
  return `${end > 0 ? cut.slice(0, end) : cut}…`
}

export const titleFrom = (text: string): string => {
  const [line = ""] = text
    .split("\n")
    .map((each) => each.replace(/^[#>*\s-]+/, "").trim())
    .filter((each) => each !== "")
  return line.length > 120 ? `${line.slice(0, 119)}…` : line
}

export const matchesMemory = (memory: Memory, query: string): boolean => {
  const text = [
    memory.statement,
    memory.rationale,
    MEMORY_CATEGORY_LABELS[memory.category],
    memory.source.label ?? "",
  ]
    .join("\n")
    .toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

export interface MemoryGroups {
  readonly suggested: ReadonlyArray<Memory>
  readonly approved: ReadonlyArray<Memory>
  readonly inactive: ReadonlyArray<Memory>
}

export const groupMemories = (memories: ReadonlyArray<Memory>): MemoryGroups => ({
  suggested: memories.filter((memory) => memory.state === "suggested"),
  approved: memories
    .filter((memory) => memory.state === "approved")
    .toSorted((a, b) => Number(b.pinned) - Number(a.pinned)),
  inactive: memories.filter(
    (memory) => memory.state === "disabled" || memory.state === "superseded",
  ),
})

export interface Rival {
  readonly kind: MemoryConflictKind
  readonly memory: Memory
}

export const rivalsOf = (
  memory: Memory,
  memories: ReadonlyArray<Memory>,
  conflicts: ReadonlyArray<MemoryConflict>,
): ReadonlyArray<Rival> =>
  conflicts.flatMap((conflict) => {
    const other =
      conflict.memoryId === memory.id
        ? conflict.otherId
        : conflict.otherId === memory.id
          ? conflict.memoryId
          : undefined
    const found = memories.find((each) => each.id === other)
    return found === undefined ? [] : [{ kind: conflict.kind, memory: found }]
  })

/** The approved memories a statement repeats or goes against, before it is saved. */
export const rivalsOfDraft = (
  draft: {
    readonly statement: string
    readonly projectId: string | null
    readonly id: string | undefined
  },
  memories: ReadonlyArray<Memory>,
): ReadonlyArray<Rival> =>
  draft.statement.trim() === ""
    ? []
    : memories.flatMap((memory) => {
        if (memory.id === draft.id || memory.state !== "approved") return []
        const apart =
          memory.projectId !== null &&
          draft.projectId !== null &&
          memory.projectId !== draft.projectId
        const kind = apart ? undefined : relateStatements(draft.statement, memory.statement)
        return kind === undefined ? [] : [{ kind, memory }]
      })
