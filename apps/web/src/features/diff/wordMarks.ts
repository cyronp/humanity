import { type DiffLine, linePartners, wordSegments, type WordSegment } from "@humanity/diff"
import type { CodeMark } from "@/components/CodeLine"

const MOSTLY_CHANGED = 0.6

const rangesOf = (segments: ReadonlyArray<WordSegment>): ReadonlyArray<CodeMark> => {
  const marks: Array<CodeMark> = []
  let offset = 0
  for (const segment of segments) {
    const end = offset + segment.text.length
    if (segment.changed && segment.text.trim() !== "") marks.push({ start: offset, end })
    offset = end
  }
  return marks
}

const changedShare = (segments: ReadonlyArray<WordSegment>, length: number) =>
  length === 0
    ? 1
    : segments
        .filter((segment) => segment.changed)
        .reduce((sum, segment) => sum + segment.text.length, 0) / length

export const wordMarks = (
  rows: ReadonlyArray<DiffLine>,
): ReadonlyMap<number, ReadonlyArray<CodeMark>> => {
  const marks = new Map<number, ReadonlyArray<CodeMark>>()
  for (const [position, partner] of linePartners(rows)) {
    const row = rows[position]
    const other = rows[partner]
    if (row?.kind !== "remove" || other === undefined) continue
    const segments = wordSegments(row.text, other.text)
    if (
      changedShare(segments.old, row.text.length) > MOSTLY_CHANGED &&
      changedShare(segments.new, other.text.length) > MOSTLY_CHANGED
    ) {
      continue
    }
    marks.set(position, rangesOf(segments.old))
    marks.set(partner, rangesOf(segments.new))
  }
  return marks
}
