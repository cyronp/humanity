import { type AgentComment, type FileDiff, plural, PROVIDER_NAMES } from "@humanity/contracts"
import { toDiffLines } from "@humanity/diff"
import { endsAtTheFiles, type ReviewComment, shownIn } from "./reviewComments.ts"

export const FIX_THIS = "Fix this."

interface NumberedLine {
  readonly line: number
  readonly text: string
}

const linesOf = (file: FileDiff, side: AgentComment["side"]): ReadonlyArray<NumberedLine> =>
  file.hunks.flatMap((hunk) =>
    toDiffLines(hunk).flatMap((row): ReadonlyArray<NumberedLine> => {
      const line =
        side === "new" ? row.newNumber : row.kind === "remove" ? row.oldNumber : undefined
      return line === undefined ? [] : [{ line, text: row.text }]
    }),
  )

const lineNow = (
  lines: ReadonlyArray<NumberedLine>,
  { line, lineText }: AgentComment,
  follows: boolean,
): number | undefined => {
  const same = lines.filter((each) => each.text === lineText)
  if (same.some((each) => each.line === line)) return line
  if (!follows || lineText.trim() === "") return undefined
  return same.reduce<number | undefined>(
    (nearest, each) =>
      nearest === undefined || Math.abs(each.line - line) < Math.abs(nearest - line)
        ? each.line
        : nearest,
    undefined,
  )
}

export const placeAgentComments = (
  files: ReadonlyArray<FileDiff>,
  comments: ReadonlyArray<AgentComment>,
  place: string,
): ReadonlyArray<AgentComment> => {
  if (comments.length === 0) return comments
  const follows = endsAtTheFiles(place)
  return files.flatMap((file) => {
    const here = comments.filter(
      (comment) =>
        comment.path === file.filePath &&
        (follows ? shownIn(comment, place) : comment.side === "new"),
    )
    if (here.length === 0) return []
    const lines = { new: linesOf(file, "new"), old: linesOf(file, "old") }
    return here
      .flatMap((comment) => {
        const line = lineNow(lines[comment.side], comment, follows)
        return line === undefined ? [] : [{ ...comment, line }]
      })
      .sort((a, b) => a.line - b.line)
  })
}

export const unanswered = (
  placed: ReadonlyArray<AgentComment>,
  answers: ReadonlyArray<ReviewComment>,
): ReadonlyArray<AgentComment> =>
  placed.filter((comment) => !answers.some((answer) => answer.answers?.id === comment.id))

export const authorsOf = (comments: ReadonlyArray<AgentComment>): string =>
  [...new Set(comments.map((comment) => PROVIDER_NAMES[comment.provider]))].join(" and ")

export const commentsHere = (
  path: string,
  placed: ReadonlyArray<AgentComment>,
  own: ReadonlyArray<ReviewComment>,
): { readonly count: number; readonly title: string } | undefined => {
  const said = placed.filter((comment) => comment.path === path)
  const mine = own.filter((comment) => comment.path === path)
  const count = said.length + mine.length
  if (count === 0) return undefined
  return {
    count,
    title: [
      ...(said.length === 0 ? [] : [`${plural(said.length, "comment")} from ${authorsOf(said)}`]),
      ...(mine.length === 0 ? [] : [`${plural(mine.length, "comment")} of yours`]),
    ].join(", "),
  }
}
