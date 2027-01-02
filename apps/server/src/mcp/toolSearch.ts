export interface SearchableTool {
  readonly name: string
  readonly title?: string
  readonly description?: string
  readonly inputSchema?: unknown
}

const MAX_FOUND = 12
// Antigravity cuts a tool's result at about 10 KB, which would break the schemas in it.
const MAX_BYTES = 8_000

const wordsOf = (text: string): ReadonlyArray<string> =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "")

const COMMON = new Set([
  "a",
  "an",
  "and",
  "for",
  "in",
  "of",
  "on",
  "or",
  "the",
  "this",
  "to",
  "with",
])
const SHORT = 4

/** `schedule` finds `scheduled`, but `pr` must not find `preview`. */
const same = (word: string, term: string) =>
  word === term || (term.length >= SHORT && word.startsWith(term))

const scoreOf = (tool: SearchableTool, terms: ReadonlyArray<string>): number => {
  const name = wordsOf(tool.name)
  const title = wordsOf(tool.title ?? "")
  const description = wordsOf(tool.description ?? "")
  return terms.reduce((score, term) => {
    if (name.some((word) => same(word, term))) return score + 10
    if (title.some((word) => same(word, term))) return score + 4
    return description.some((word) => same(word, term)) ? score + 1 : score
  }, 0)
}

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8")

/** The tools that fit the words best, first. Those past the size a reply may have keep their name only. */
export const searchTools = (available: ReadonlyArray<SearchableTool>, query: string): string => {
  const names = new Set(query.toLowerCase().split(/[\s,]+/))
  const exact = available.filter((tool) => names.has(tool.name))
  const terms = wordsOf(query).filter((word) => !COMMON.has(word))
  const found =
    exact.length > 0
      ? exact
      : terms.length === 0
        ? available
        : available
            .map((tool) => ({ tool, score: scoreOf(tool, terms) }))
            .filter(({ score }) => score > 0)
            .sort((a, b) => b.score - a.score)
            .map(({ tool }) => tool)
  if (found.length === 0) {
    return `No tools matched "${query}". Available deferred tools: ${available.map((tool) => tool.name).join(", ")}.`
  }
  const tools: Array<SearchableTool> = []
  let size = 0
  for (const { name, title, description, inputSchema } of found.slice(0, MAX_FOUND)) {
    const shown = { name, title, description, inputSchema } as SearchableTool
    size += bytes(shown)
    if (tools.length > 0 && size > MAX_BYTES) break
    tools.push(shown)
  }
  const more = found.slice(tools.length).map((tool) => tool.name)
  return JSON.stringify({
    tools,
    ...(more.length === 0 ? {} : { more, note: "Search a name in `more` for its arguments." }),
  })
}
