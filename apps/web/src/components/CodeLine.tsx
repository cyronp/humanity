import type { CodeToken } from "@/lib/highlighter"

export interface CodeMark {
  readonly start: number
  readonly end: number
}

export interface MarkedPiece {
  readonly text: string
  readonly marked: boolean
  readonly style?: CodeToken["style"] | undefined
}

export const markPieces = (
  tokens: ReadonlyArray<{
    readonly content: string
    readonly style?: CodeToken["style"] | undefined
  }>,
  marks: ReadonlyArray<CodeMark>,
): ReadonlyArray<MarkedPiece> => {
  const pieces: Array<MarkedPiece> = []
  let offset = 0
  for (const token of tokens) {
    const end = offset + token.content.length
    const cuts = new Set<number>([offset, end])
    for (const mark of marks) {
      if (mark.start > offset && mark.start < end) cuts.add(mark.start)
      if (mark.end > offset && mark.end < end) cuts.add(mark.end)
    }
    const sorted = [...cuts].sort((a, b) => a - b)
    for (let index = 0; index < sorted.length - 1; index++) {
      const from = sorted[index] ?? offset
      const to = sorted[index + 1] ?? end
      if (to <= from) continue
      pieces.push({
        text: token.content.slice(from - offset, to - offset),
        marked: marks.some((mark) => mark.start <= from && mark.end >= to),
        style: token.style,
      })
    }
    offset = end
  }
  return pieces
}

export function CodeLine({
  text,
  tokens,
  marks,
  markClassName,
}: {
  readonly text: string
  readonly tokens: ReadonlyArray<CodeToken> | undefined
  readonly marks?: ReadonlyArray<CodeMark> | undefined
  readonly markClassName?: string | undefined
}) {
  if (marks !== undefined && marks.length > 0 && text !== "") {
    const source =
      tokens === undefined || tokens.length === 0 ? [{ content: text, style: undefined }] : tokens
    return markPieces(source, marks).map((piece, position) => (
      <span
        key={position}
        className={piece.marked ? `shiki-token ${markClassName ?? ""}` : "shiki-token"}
        style={piece.style}
      >
        {piece.text}
      </span>
    ))
  }
  if (tokens === undefined) return text === "" ? "​" : text
  if (tokens.length === 0) return "​"
  return tokens.map((token, position) => (
    <span key={position} className="shiki-token" style={token.style}>
      {token.content}
    </span>
  ))
}
