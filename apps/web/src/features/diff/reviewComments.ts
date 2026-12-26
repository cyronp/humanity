import type { FileDiff } from "@humanity/contracts"
import { toDiffLines } from "@humanity/diff"
import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"
import { readStoredJson, writeStored } from "@/lib/storage"

export type CommentSide = "new" | "old"

export interface CommentAnchor {
  readonly path: string
  readonly side: CommentSide
  readonly line: number
  readonly lineText: string
}

export interface AnsweredComment {
  readonly id: string
  readonly body: string
}

export interface ReviewComment extends CommentAnchor {
  readonly id: string
  readonly body: string
  readonly scope?: string | undefined
  readonly answers?: AnsweredComment | undefined
}

const UNCOMMITTED = "uncommitted"

type Scoped = Pick<ReviewComment, "side" | "scope">

const scopeOf = (comment: Scoped): string => comment.scope ?? UNCOMMITTED

export const endsAtTheFiles = (scope: string): boolean =>
  scope === UNCOMMITTED || scope === "branch"

const QUOTE_LIMIT = 200
const ANSWERED_LIMIT = 1_000

const storageKey = (sessionId: string) => `humanity.reviewComments.${sessionId}`

const isAnswered = (value: unknown): value is AnsweredComment => {
  if (typeof value !== "object" || value === null) return false
  const fields = value as Record<string, unknown>
  return typeof fields["id"] === "string" && typeof fields["body"] === "string"
}

const isComment = (value: unknown): value is ReviewComment => {
  if (typeof value !== "object" || value === null) return false
  const fields = value as Record<string, unknown>
  return (
    typeof fields["id"] === "string" &&
    typeof fields["path"] === "string" &&
    (fields["side"] === "new" || fields["side"] === "old") &&
    typeof fields["line"] === "number" &&
    typeof fields["lineText"] === "string" &&
    typeof fields["body"] === "string" &&
    (fields["scope"] === undefined || typeof fields["scope"] === "string") &&
    (fields["answers"] === undefined || isAnswered(fields["answers"]))
  )
}

const read = (sessionId: string): ReadonlyArray<ReviewComment> => {
  const parsed = readStoredJson(storageKey(sessionId))
  return Array.isArray(parsed) ? parsed.filter(isComment) : []
}

const write = (sessionId: string, comments: ReadonlyArray<ReviewComment>) =>
  writeStored(storageKey(sessionId), comments.length === 0 ? null : JSON.stringify(comments))

const commentsAtom = Atom.family((sessionId: string) =>
  Atom.writable(
    () => read(sessionId),
    (ctx, next: ReadonlyArray<ReviewComment>) => {
      write(sessionId, next)
      ctx.setSelf(next)
    },
  ).pipe(Atom.keepAlive),
)

const current = (sessionId: string) => registry.get(commentsAtom(sessionId))

const set = (sessionId: string, next: ReadonlyArray<ReviewComment>) =>
  registry.set(commentsAtom(sessionId), next)

export const pendingChangeKey = (changeId: string) => `change-${changeId}`

export const reviewComments = (sessionId: string) => ({
  add: (
    { path, side, line, lineText }: CommentAnchor,
    body: string,
    scope: string = UNCOMMITTED,
    answers?: AnsweredComment,
  ) =>
    set(sessionId, [
      ...current(sessionId),
      {
        path,
        side,
        line,
        lineText,
        id: crypto.randomUUID(),
        body,
        ...(scope === UNCOMMITTED ? {} : { scope }),
        ...(answers === undefined ? {} : { answers }),
      },
    ]),
  addAll: (comments: ReadonlyArray<ReviewComment>) =>
    set(sessionId, [
      ...current(sessionId),
      ...comments.map((comment) => ({ ...comment, id: crypto.randomUUID() })),
    ]),
  update: (id: string, body: string) =>
    set(
      sessionId,
      current(sessionId).map((comment) => (comment.id === id ? { ...comment, body } : comment)),
    ),
  remove: (id: string) =>
    set(
      sessionId,
      current(sessionId).filter((comment) => comment.id !== id),
    ),
  clear: () => set(sessionId, []),
})

export const useReviewComments = (sessionId: string): ReadonlyArray<ReviewComment> =>
  useAtomValue(commentsAtom(sessionId))

export const madeIn = (comment: Scoped, scope: string): boolean => scopeOf(comment) === scope

export const shownIn = (comment: Scoped, scope: string): boolean =>
  madeIn(comment, scope) ||
  (comment.side === "new" && endsAtTheFiles(scope) && endsAtTheFiles(scopeOf(comment)))

export const sameAnchor = (comment: CommentAnchor, anchor: CommentAnchor): boolean =>
  comment.path === anchor.path && comment.side === anchor.side && comment.line === anchor.line

const quote = (text: string, limit = QUOTE_LIMIT) => {
  const line = text.replace(/\s+$/, "")
  return line.length > limit ? `${line.slice(0, limit)}…` : line
}

const sortKey = (comment: ReviewComment) =>
  `${comment.path}\u0000${String(comment.line).padStart(8, "0")}`

const reviewedWhat = (comments: ReadonlyArray<ReviewComment>): string => {
  const scopes = new Set(comments.map(scopeOf))
  if (scopes.size !== 1) return "this thread's changes"
  return scopes.has(UNCOMMITTED)
    ? "the uncommitted changes"
    : scopes.has("branch")
      ? "this branch's changes"
      : "one turn's changes"
}

export const formatReviewComments = (
  comments: ReadonlyArray<ReviewComment>,
  heading = `My review comments on ${reviewedWhat(comments)} (${comments.length}):`,
): string => {
  const sorted = [...comments].sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
  const entries = sorted.map((comment) =>
    [
      `${comment.path}, ${comment.side === "old" ? "removed line" : "line"} ${comment.line}:`,
      `> ${quote(comment.lineText)}`,
      ...(comment.answers === undefined
        ? []
        : [`You commented: "${quote(comment.answers.body.replace(/\s+/g, " "), ANSWERED_LIMIT)}"`]),
      comment.body.trim(),
    ].join("\n"),
  )
  return [heading, ...entries].join("\n\n")
}

export const staleComments = (
  files: ReadonlyArray<FileDiff>,
  comments: ReadonlyArray<ReviewComment>,
): ReadonlySet<string> => {
  const present = new Set<string>()
  for (const file of files) {
    for (const hunk of file.hunks) {
      for (const row of toDiffLines(hunk)) {
        if (row.kind === "meta") continue
        const side = row.kind === "remove" ? "old" : "new"
        const line = side === "old" ? row.oldNumber : row.newNumber
        if (line !== undefined)
          present.add(`${file.filePath}\u0000${side}\u0000${line}\u0000${row.text}`)
      }
    }
  }
  return new Set(
    comments
      .filter(
        (comment) =>
          !present.has(
            `${comment.path}\u0000${comment.side}\u0000${comment.line}\u0000${comment.lineText}`,
          ),
      )
      .map((comment) => comment.id),
  )
}
