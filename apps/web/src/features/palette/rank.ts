import { defaultFilter } from "cmdk"

export interface Rankable {
  readonly title: string
  readonly keywords: ReadonlyArray<string>
  /** How much it is used, from `frecency`. Orders what matches equally well. */
  readonly use?: number | undefined
}

const wordsOf = (text: string): ReadonlyArray<string> =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "")

const FUZZY_FLOOR = 0.05

/** How well something matches, 0 when it does not: its title first, then what describes it. */
export const matchScore = ({ title, keywords }: Rankable, query: string): number => {
  const needle = query.trim().toLowerCase()
  const name = title.toLowerCase()
  if (name === needle) return 6
  if (name.startsWith(needle)) return 5
  const sought = wordsOf(needle)
  if (sought.length === 0) return name.includes(needle) ? 3 : 0
  const inTitle = wordsOf(title)
  const starts = (words: ReadonlyArray<string>) =>
    sought.every((each) => words.some((word) => word.startsWith(each)))
  if (starts(inTitle)) return 4
  if (name.includes(needle) || sought.every((each) => name.includes(each))) return 3
  if (starts([...inTitle, ...keywords.flatMap(wordsOf)])) return 2
  return keywords.some((keyword) => keyword.toLowerCase().includes(needle)) ? 1 : 0
}

/** The matches, best first. Loose matches, as in "nwthrd", show only when nothing else does. */
export const rankMatches = <T>(
  items: ReadonlyArray<T>,
  describe: (item: T) => Rankable,
  query: string,
): ReadonlyArray<T> => {
  if (query.trim() === "") return items
  const all = items.map((item, index) => ({ item, index, about: describe(item) }))
  const exact = all.map((each) => ({ ...each, score: matchScore(each.about, query) }))
  const scored = exact.some(({ score }) => score > 0)
    ? exact
    : all
        .map((each) => ({ ...each, score: defaultFilter(each.about.title, query.trim(), []) }))
        .map((each) => (each.score < FUZZY_FLOOR ? { ...each, score: 0 } : each))
  return scored
    .filter(({ score }) => score > 0)
    .toSorted(
      (a, b) => b.score - a.score || (b.about.use ?? 0) - (a.about.use ?? 0) || a.index - b.index,
    )
    .map(({ item }) => item)
}
