import { diffWordsWithSpace } from "diff"
import type { DiffLine } from "./lines.ts"
import type { DiffHunk } from "./types.ts"

export interface WordSegment {
  readonly text: string
  readonly changed: boolean
}

export const wordSegments = (
  oldText: string,
  newText: string,
): { readonly old: ReadonlyArray<WordSegment>; readonly new: ReadonlyArray<WordSegment> } => {
  const parts = diffWordsWithSpace(oldText, newText)
  return {
    old: parts
      .filter((part) => part.added !== true)
      .map((part) => ({ text: part.value, changed: part.removed === true })),
    new: parts
      .filter((part) => part.removed !== true)
      .map((part) => ({ text: part.value, changed: part.added === true })),
  }
}

export interface SplitRow {
  readonly left: number | undefined
  readonly right: number | undefined
}

export const splitRows = (rows: ReadonlyArray<DiffLine>): ReadonlyArray<SplitRow> => {
  const result: Array<SplitRow> = []
  let position = 0
  while (position < rows.length) {
    const row = rows[position]
    if (row === undefined) break
    if (row.kind !== "remove" && row.kind !== "add") {
      result.push({ left: position, right: position })
      position++
      continue
    }
    const removed: Array<number> = []
    const added: Array<number> = []
    while (rows[position]?.kind === "remove") removed.push(position++)
    while (rows[position]?.kind === "add") added.push(position++)
    for (let pair = 0; pair < Math.max(removed.length, added.length); pair++) {
      result.push({ left: removed[pair], right: added[pair] })
    }
  }
  return result
}

export const linePartners = (rows: ReadonlyArray<DiffLine>): ReadonlyMap<number, number> => {
  const partners = new Map<number, number>()
  for (const { left, right } of splitRows(rows)) {
    if (left === undefined || right === undefined || left === right) continue
    partners.set(left, right)
    partners.set(right, left)
  }
  return partners
}

const stripCr = (line: string) => line.replace(/\r$/, "")

export const revertHunk = (content: string, hunk: DiffHunk): string | undefined => {
  const crlf = content.includes("\r\n")
  const lines = content.split("\n")
  const body = hunk.lines.filter((line) => !line.startsWith("\\"))
  const newSide = body.filter((line) => !line.startsWith("-")).map((line) => stripCr(line.slice(1)))
  const oldSide = body.filter((line) => !line.startsWith("+")).map((line) => stripCr(line.slice(1)))
  const start = hunk.newLines === 0 ? hunk.newStart : hunk.newStart - 1
  if (start < 0 || start + newSide.length > lines.length) return undefined
  for (let offset = 0; offset < newSide.length; offset++) {
    if (stripCr(lines[start + offset] ?? "") !== newSide[offset]) return undefined
  }
  const restored = oldSide.map((line) => (crlf ? `${line}\r` : line))
  return [...lines.slice(0, start), ...restored, ...lines.slice(start + newSide.length)].join("\n")
}
