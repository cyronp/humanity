import { type Bookmark, groupBy } from "@humanity/contracts"

export type KeepKind = "rule" | "bookmark"

export const KEEP_LABELS: Readonly<Record<KeepKind, string>> = {
  rule: "Rule",
  bookmark: "Bookmark",
}

export const KEEP_LIMITS: Readonly<Record<KeepKind, number>> = { rule: 600, bookmark: 200 }

export const bookmarksByMessage = (
  bookmarks: ReadonlyArray<Bookmark>,
): ReadonlyMap<string, ReadonlyArray<Bookmark>> =>
  groupBy(
    bookmarks.filter((each) => each.kind === "message"),
    (each) => each.targetId,
  )

/** The part of a message that is selected, or all of it when the selection is elsewhere. */
export const selectedIn = (text: string, selection: string): string => {
  const picked = selection.trim()
  const flat = (value: string) => value.replace(/\s+/g, " ")
  return picked !== "" && flat(text).includes(flat(picked)) ? picked : text
}

/** The first words of a message as a rule to edit: short, on one line, without code. */
export const ruleFrom = (text: string): string => {
  const plain = text
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (plain.length <= KEEP_LIMITS.rule) return plain
  const cut = plain.slice(0, KEEP_LIMITS.rule - 1)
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
