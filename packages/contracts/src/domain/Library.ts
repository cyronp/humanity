import { Schema } from "effect"
import { ProjectId } from "./Project.ts"
import { ModelDefault } from "./Provider.ts"
import { SessionId } from "./Session.ts"

export const BookmarkKind = Schema.Literals(["message", "decision", "replay"])
export type BookmarkKind = typeof BookmarkKind.Type

export const BookmarkDraft = Schema.Struct({
  sessionId: SessionId,
  kind: BookmarkKind,
  /** The id of the message, the decision or, in an old bookmark, the replay entry. */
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

export interface TemplateBlank {
  readonly name: string
  readonly start: number
  readonly end: number
}

/** Where a text holds blanks, like `{{ticket}}`. */
export const templateBlanks = (text: string): ReadonlyArray<TemplateBlank> =>
  [...text.matchAll(VARIABLE)].map((match) => ({
    name: match[1] ?? "",
    start: match.index,
    end: match.index + match[0].length,
  }))

export const templateVariables = (text: string): ReadonlyArray<string> => [
  ...new Set(templateBlanks(text).map((blank) => blank.name)),
]

/** The template as a draft, with its blanks still in it and its files mentioned. */
export const templateDraft = (template: Pick<PromptTemplate, "text" | "files">): string => {
  const mentions = template.files
    .map((file) => `@${file}`)
    .filter((mention) => !template.text.includes(mention))
  return mentions.length === 0 ? template.text : `${template.text}\n\n${mentions.join(" ")}`
}
