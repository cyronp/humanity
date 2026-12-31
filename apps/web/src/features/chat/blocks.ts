import { type ChecksResult, type ForgeIssueDetail, pastedText, plural } from "@humanity/contracts"

export type BlockKind =
  "checks" | "comments" | "issue" | "terminal" | "page" | "element" | "log" | "paste" | "citation"

export interface BlockLabel {
  readonly kind: BlockKind
  readonly title: string
  readonly detail?: string | undefined
}

export interface DraftBlock extends BlockLabel {
  readonly id: string
  readonly text: string
}

export type InsertBlock = (text: string, label?: BlockLabel) => void

export const PASTE_LINES = 40

export const PASTE_CHARACTERS = 8_000

export const lineCount = (text: string): number => text.trimEnd().split(/\r\n|\r|\n/).length

export const isLongPaste = (text: string): boolean =>
  text.length > PASTE_CHARACTERS || lineCount(text) > PASTE_LINES

const messagePart = (block: DraftBlock): string => {
  const text = block.text.trim()
  if (!text) return text
  if (block.kind === "paste") return pastedText(text)
  if (block.kind !== "citation") return text
  const quoted = text
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n")
  return `From the agent’s reply:\n${quoted}`
}

export const composeMessage = (text: string, blocks: ReadonlyArray<DraftBlock>): string =>
  [text.trim(), ...blocks.map(messagePart)].filter((part) => part !== "").join("\n\n")

const joined = (...parts: ReadonlyArray<string>): string =>
  parts.filter((part) => part !== "").join(", ")

export const checksLabel = (results: ReadonlyArray<ChecksResult>): BlockLabel => {
  const failed = results.filter((result) => result.outcome === "failed")
  return {
    kind: "checks",
    title: "Checks output",
    detail: joined(...failed.map((result) => result.suite)),
  }
}

export const commentsLabel = (
  comments: ReadonlyArray<{ readonly path?: string | null | undefined }>,
): BlockLabel => {
  const paths = [...new Set(comments.flatMap((comment) => (comment.path ? [comment.path] : [])))]
  const [only] = paths
  return {
    kind: "comments",
    title: plural(comments.length, "review comment"),
    detail:
      only === undefined
        ? undefined
        : paths.length === 1
          ? only.split("/").at(-1)
          : plural(paths.length, "file"),
  }
}

export const issueLabel = ({ issue, comments }: ForgeIssueDetail): BlockLabel => ({
  kind: "issue",
  title: `Issue #${issue.number}`,
  detail:
    comments.length === 0 ? issue.title : `${issue.title}, ${plural(comments.length, "comment")}`,
})

export const terminalLabelOf = (title: string, text: string): BlockLabel => ({
  kind: "terminal",
  title,
  detail: plural(lineCount(text), "line"),
})

export const pasteLabel = (text: string): BlockLabel => ({
  kind: "paste",
  title: "Pasted text",
  detail: plural(lineCount(text), "line"),
})

export const citation = (selection: string): { text: string; label: BlockLabel } => {
  const quote = selection.trim().replaceAll(/\r\n?/g, "\n")
  return {
    text: quote,
    label: { kind: "citation", title: "Agent reply", detail: quote.replaceAll(/\s+/g, " ") },
  }
}

export const spliceText = (
  text: string,
  inserted: string,
  start: number,
  end: number,
): { readonly text: string; readonly caret: number } => {
  const from = Math.max(0, Math.min(start, text.length))
  const to = Math.max(from, Math.min(end, text.length))
  return {
    text: `${text.slice(0, from)}${inserted}${text.slice(to)}`,
    caret: from + inserted.length,
  }
}
