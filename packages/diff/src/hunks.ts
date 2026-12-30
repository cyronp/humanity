import { structuredPatch } from "diff"
import type { ChangeKind, DiffHunk, Hunk } from "./types.ts"

export const DEFAULT_CONTEXT_LINES = 3

const splitSingleSided = (
  text: string,
  sign: "+" | "-",
): { readonly count: number; readonly lines: Array<string> } => {
  const trailingNewline = text.endsWith("\n")
  const raw = trailingNewline ? text.slice(0, -1).split("\n") : text.split("\n")
  const lines = new Array<string>(trailingNewline ? raw.length : raw.length + 1)
  for (let i = 0; i < raw.length; i++) lines[i] = sign + raw[i]!
  if (!trailingNewline) lines[raw.length] = "\\ No newline at end of file"
  return { count: raw.length, lines }
}

export const computeHunks = (
  original: string,
  proposed: string,
  options: { readonly context?: number; readonly idPrefix?: string } = {},
): Array<Hunk> => {
  if (original === proposed) return []
  const prefix = options.idPrefix ?? "hunk"
  if (original === "") {
    const { count, lines } = splitSingleSided(proposed, "+")
    return [
      {
        id: `${prefix}-1`,
        index: 1,
        oldStart: 1,
        oldLines: 0,
        newStart: 1,
        newLines: count,
        lines,
        status: "pending" as const,
      },
    ]
  }
  if (proposed === "") {
    const { count, lines } = splitSingleSided(original, "-")
    return [
      {
        id: `${prefix}-1`,
        index: 1,
        oldStart: 1,
        oldLines: count,
        newStart: 1,
        newLines: 0,
        lines,
        status: "pending" as const,
      },
    ]
  }
  const patch = structuredPatch("a", "b", original, proposed, undefined, undefined, {
    context: options.context ?? DEFAULT_CONTEXT_LINES,
  })
  return patch.hunks.map((hunk, position) => ({
    id: `${prefix}-${position + 1}`,
    index: position + 1,
    oldStart: hunk.oldStart,
    oldLines: hunk.oldLines,
    newStart: hunk.newStart,
    newLines: hunk.newLines,
    lines: hunk.lines,
    status: "pending" as const,
  }))
}

export const changeKind = (fileExists: boolean): ChangeKind => (fileExists ? "modify" : "create")

export const hunkHeader = (hunk: DiffHunk): string => {
  const oldStart = hunk.oldLines === 0 ? hunk.oldStart - 1 : hunk.oldStart
  const newStart = hunk.newLines === 0 ? hunk.newStart - 1 : hunk.newStart
  return `@@ -${oldStart},${hunk.oldLines} +${newStart},${hunk.newLines} @@`
}
