const AROUND = 4
const WIDEST = 200

export interface Excerpt {
  readonly first: number
  readonly lines: ReadonlyArray<string>
}

export const excerptOf = (content: string, line: number | null): Excerpt => {
  const all = content.replace(/\s+$/, "").split(/\r?\n/)
  const size = AROUND * 2 + 1
  const middle = Math.min(line ?? 1, all.length)
  const start = Math.max(0, Math.min(middle - 1 - AROUND, all.length - size))
  const picked = all.slice(start, start + size).map((text) => text.replaceAll("\t", "  "))
  const indents = picked.filter((text) => text.trim() !== "").map((text) => text.search(/\S/))
  const indent = indents.length === 0 ? 0 : Math.min(...indents)
  return { first: start + 1, lines: picked.map((text) => text.slice(indent, indent + WIDEST)) }
}
