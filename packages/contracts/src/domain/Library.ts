import { Schema } from "effect"
import { ProjectId } from "./Project.ts"
import { ModelDefault } from "./Provider.ts"
import { SessionId } from "./Session.ts"

export const BookmarkKind = Schema.Literals(["message", "decision", "replay"])
export type BookmarkKind = typeof BookmarkKind.Type

export const BookmarkDraft = Schema.Struct({
  sessionId: SessionId,
  kind: BookmarkKind,
  /** The id of the message, decision or replay entry. */
  targetId: Schema.String.check(Schema.isMaxLength(200)),
  /** The message to scroll to, when the target is not one itself. */
  messageId: Schema.NullOr(Schema.String.check(Schema.isMaxLength(200))),
  title: Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(200)),
  note: Schema.String.check(Schema.isMaxLength(2_000)),
})
export type BookmarkDraft = typeof BookmarkDraft.Type

export const Bookmark = Schema.Struct({
  ...BookmarkDraft.fields,
  id: Schema.String,
  projectId: ProjectId,
  threadTitle: Schema.String,
  /** False once its thread, message or decision is gone. */
  available: Schema.Boolean,
  createdAt: Schema.String,
})
export type Bookmark = typeof Bookmark.Type

export const matchesBookmark = (
  bookmark: Pick<Bookmark, "title" | "note">,
  query: string,
): boolean => {
  const text = `${bookmark.title}\n${bookmark.note}`.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

export const MAX_TEMPLATE_LENGTH = 20_000

export const PromptTemplateDraft = Schema.Struct({
  id: Schema.optional(Schema.String),
  /** Null is a personal template, for every project. */
  projectId: Schema.NullOr(ProjectId),
  name: Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(80)),
  text: Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(MAX_TEMPLATE_LENGTH)),
  /** Files of the project, mentioned in the draft and read only when it is sent. */
  files: Schema.Array(Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(500))).check(
    Schema.isMaxLength(20),
  ),
  model: Schema.NullOr(ModelDefault),
})
export type PromptTemplateDraft = typeof PromptTemplateDraft.Type

export const PromptTemplate = Schema.Struct({
  ...PromptTemplateDraft.fields,
  id: Schema.String,
  updatedAt: Schema.String,
})
export type PromptTemplate = typeof PromptTemplate.Type

const VARIABLE = /\{\{\s*([\p{L}_][\p{L}\p{N}_ -]{0,39}?)\s*\}\}/gu

export const templateVariables = (text: string): ReadonlyArray<string> => [
  ...new Set([...text.matchAll(VARIABLE)].map((match) => match[1] ?? "")),
]

export interface ExpandedTemplate {
  readonly text: string
  readonly missing: ReadonlyArray<string>
}

/** The template as a draft. A value is put in as it is: it is never read as another variable. */
export const expandTemplate = (
  template: Pick<PromptTemplate, "text" | "files">,
  values: Readonly<Record<string, string>>,
): ExpandedTemplate => {
  const missing = templateVariables(template.text).filter(
    (name) => (values[name] ?? "").trim() === "",
  )
  const text = template.text.replace(VARIABLE, (found, name: string) => {
    const value = values[name] ?? ""
    return value.trim() === "" ? found : value
  })
  const mentions = template.files
    .map((file) => `@${file}`)
    .filter((mention) => !text.includes(mention))
  return { text: mentions.length === 0 ? text : `${text}\n\n${mentions.join(" ")}`, missing }
}
