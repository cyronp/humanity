import { Schema } from "effect"

export const SymbolEntry = Schema.Struct({
  name: Schema.String,
  kind: Schema.String,
  path: Schema.String,
  line: Schema.Number,
})
export type SymbolEntry = typeof SymbolEntry.Type

export const SYMBOL_RESULT_LIMIT = 20

export const SYMBOL_QUERY_MIN = 2

export const isSymbolQuery = (query: string): boolean =>
  query.length >= SYMBOL_QUERY_MIN && query.length <= 80 && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(query)

const KEYWORDS = [
  "function",
  "class",
  "interface",
  "type",
  "enum",
  "const",
  "let",
  "var",
  "def",
  "fn",
  "func",
  "struct",
  "trait",
  "module",
  "object",
  "record",
  "protocol",
] as const

export const symbolGrepPattern = (query: string): string =>
  `(^|[^A-Za-z0-9_$])(${KEYWORDS.join("|")})\\*?[[:space:]]+[A-Za-z0-9_$]*${query.replaceAll("$", "\\$")}[A-Za-z0-9_$]*`

const DEFINITION = new RegExp(
  `(?:^|[^A-Za-z0-9_$])(${KEYWORDS.join("|")})\\*?\\s+([A-Za-z_$][A-Za-z0-9_$]*)`,
  "g",
)

const KIND_NAMES: Readonly<Record<string, string>> = {
  def: "function",
  fn: "function",
  func: "function",
  let: "variable",
  var: "variable",
  const: "constant",
}

export const definitionsIn = (
  content: string,
  query: string,
): ReadonlyArray<{ readonly name: string; readonly kind: string }> => {
  const lowered = query.toLowerCase()
  const found: Array<{ readonly name: string; readonly kind: string }> = []
  for (const match of content.matchAll(DEFINITION)) {
    const keyword = match[1] ?? ""
    const name = match[2] ?? ""
    if (!name.toLowerCase().includes(lowered)) continue
    found.push({ name, kind: KIND_NAMES[keyword] ?? keyword })
  }
  return found
}

const rank = (name: string, query: string): number => {
  const lowered = name.toLowerCase()
  const wanted = query.toLowerCase()
  if (name === query) return 0
  if (lowered === wanted) return 1
  if (lowered.startsWith(wanted)) return 2
  return 3
}

export const parseSymbolGrep = (output: string, query: string): ReadonlyArray<SymbolEntry> => {
  const symbols: Array<SymbolEntry> = []
  const seen = new Set<string>()
  for (const record of output.split("\n")) {
    const first = record.indexOf("\0")
    if (first <= 0) continue
    const second = record.indexOf("\0", first + 1)
    if (second <= first) continue
    const path = record.slice(0, first)
    const line = Number(record.slice(first + 1, second))
    if (!Number.isInteger(line)) continue
    for (const definition of definitionsIn(record.slice(second + 1), query)) {
      const key = `${path}:${line}:${definition.name}`
      if (seen.has(key)) continue
      seen.add(key)
      symbols.push({ ...definition, path, line })
    }
  }
  return symbols
    .sort(
      (a, b) =>
        rank(a.name, query) - rank(b.name, query) ||
        a.name.length - b.name.length ||
        a.path.localeCompare(b.path) ||
        a.line - b.line,
    )
    .slice(0, SYMBOL_RESULT_LIMIT)
}

export const symbolNote = (symbol: Pick<SymbolEntry, "name" | "line">): string =>
  `(\`${symbol.name}\`, line ${symbol.line})`

export const symbolsInFile = (
  content: string,
): ReadonlyArray<{ readonly name: string; readonly kind: string; readonly line: number }> =>
  content
    .split("\n")
    .flatMap((text, index) =>
      definitionsIn(text, "").map((definition) => ({ ...definition, line: index + 1 })),
    )
