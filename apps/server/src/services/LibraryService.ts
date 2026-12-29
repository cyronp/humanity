import {
  type Bookmark,
  type BookmarkDraft,
  BookmarkKind,
  ModelDefault,
  ProjectId,
  type ProjectNotFound,
  type PromptTemplate,
  type PromptTemplateDraft,
  SessionId,
  type SessionNotFound,
} from "@humanity/contracts"
import { Context, DateTime, Effect, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { randomUUID } from "node:crypto"
import { ProjectService } from "./ProjectService.ts"
import { SessionService } from "./SessionService.ts"

const now = Effect.map(DateTime.now, DateTime.formatIso)

const BookmarkRow = Schema.Struct({
  id: Schema.String,
  project_id: ProjectId,
  session_id: SessionId,
  thread_title: Schema.String,
  kind: BookmarkKind,
  target_id: Schema.String,
  message_id: Schema.NullOr(Schema.String),
  title: Schema.String,
  note: Schema.String,
  created_at: Schema.String,
  available: Schema.Number,
})

const toBookmark = (row: typeof BookmarkRow.Type): Bookmark => ({
  id: row.id,
  projectId: row.project_id,
  sessionId: row.session_id,
  threadTitle: row.thread_title,
  kind: row.kind,
  targetId: row.target_id,
  messageId: row.message_id,
  title: row.title,
  note: row.note,
  available: row.available === 1,
  createdAt: row.created_at,
})

const TemplateRow = Schema.Struct({
  id: Schema.String,
  project_id: Schema.NullOr(ProjectId),
  name: Schema.String,
  text: Schema.String,
  files_json: Schema.fromJsonString(Schema.Array(Schema.String)),
  model_json: Schema.NullOr(Schema.fromJsonString(ModelDefault)),
  updated_at: Schema.String,
})

const toTemplate = (row: typeof TemplateRow.Type): PromptTemplate => ({
  id: row.id,
  projectId: row.project_id,
  name: row.name,
  text: row.text,
  files: row.files_json,
  model: row.model_json,
  updatedAt: row.updated_at,
})

export class LibraryService extends Context.Service<
  LibraryService,
  {
    readonly bookmarks: Effect.Effect<ReadonlyArray<Bookmark>>
    readonly saveBookmark: (draft: BookmarkDraft) => Effect.Effect<Bookmark, SessionNotFound>
    readonly removeBookmark: (id: string) => Effect.Effect<void>
    readonly templates: Effect.Effect<ReadonlyArray<PromptTemplate>>
    readonly saveTemplate: (
      draft: PromptTemplateDraft,
    ) => Effect.Effect<PromptTemplate, ProjectNotFound>
    readonly removeTemplate: (id: string) => Effect.Effect<void>
  }
>()("humanity/LibraryService") {
  static readonly layer = Layer.effect(
    LibraryService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const sessions = yield* SessionService
      const projects = yield* ProjectService

      const findBookmarks = SqlSchema.findAll({
        Request: Schema.Void,
        Result: BookmarkRow,
        execute: () => sql`
          SELECT b.id, b.project_id, b.session_id, COALESCE(s.title, b.thread_title) AS thread_title,
            b.kind, b.target_id, b.message_id, b.title, b.note, b.created_at,
            CASE
              WHEN s.id IS NULL THEN 0
              WHEN b.kind = 'message' THEN EXISTS (SELECT 1 FROM messages WHERE id = b.target_id)
              WHEN b.kind = 'decision' THEN EXISTS (SELECT 1 FROM decisions WHERE id = b.target_id)
              WHEN b.message_id IS NOT NULL
                THEN EXISTS (SELECT 1 FROM messages WHERE id = b.message_id)
              ELSE 1
            END AS available
          FROM bookmarks b LEFT JOIN sessions s ON s.id = b.session_id
          ORDER BY b.created_at DESC, b.rowid DESC
        `,
      })
      const findTemplates = SqlSchema.findAll({
        Request: Schema.Void,
        Result: TemplateRow,
        execute: () => sql`SELECT * FROM prompt_templates ORDER BY name COLLATE NOCASE, rowid`,
      })

      const bookmarks = findBookmarks(undefined).pipe(
        Effect.map((rows) => rows.map(toBookmark)),
        Effect.orDie,
      )

      const saveBookmark = Effect.fn("LibraryService.saveBookmark")(function* (
        draft: BookmarkDraft,
      ) {
        const session = yield* sessions.get(draft.sessionId)
        yield* sql`
          INSERT INTO bookmarks ${sql.insert({
            id: randomUUID(),
            project_id: session.projectId,
            session_id: session.id,
            thread_title: session.title,
            kind: draft.kind,
            target_id: draft.targetId,
            message_id: draft.messageId,
            title: draft.title,
            note: draft.note,
            created_at: yield* now,
          })}
          ON CONFLICT (session_id, kind, target_id)
          DO UPDATE SET title = excluded.title, note = excluded.note
        `.pipe(Effect.orDie)
        return (yield* bookmarks).find(
          (each) =>
            each.sessionId === session.id &&
            each.kind === draft.kind &&
            each.targetId === draft.targetId,
        )!
      })

      const saveTemplate = Effect.fn("LibraryService.saveTemplate")(function* (
        draft: PromptTemplateDraft,
      ) {
        if (draft.projectId !== null) yield* projects.get(draft.projectId)
        const template: PromptTemplate = {
          ...draft,
          id: draft.id ?? randomUUID(),
          updatedAt: yield* now,
        }
        yield* sql`
          INSERT INTO prompt_templates ${sql.insert({
            id: template.id,
            project_id: template.projectId,
            name: template.name,
            text: template.text,
            files_json: JSON.stringify(template.files),
            model_json: template.model === null ? null : JSON.stringify(template.model),
            updated_at: template.updatedAt,
          })}
          ON CONFLICT (id) DO UPDATE SET project_id = excluded.project_id, name = excluded.name,
            text = excluded.text, files_json = excluded.files_json,
            model_json = excluded.model_json, updated_at = excluded.updated_at
        `.pipe(Effect.orDie)
        return template
      })

      return LibraryService.of({
        bookmarks,
        saveBookmark,
        removeBookmark: (id) =>
          sql`DELETE FROM bookmarks WHERE id = ${id}`.pipe(Effect.orDie, Effect.asVoid),
        templates: findTemplates(undefined).pipe(
          Effect.map((rows) => rows.map(toTemplate)),
          Effect.orDie,
        ),
        saveTemplate,
        removeTemplate: (id) =>
          sql`DELETE FROM prompt_templates WHERE id = ${id}`.pipe(Effect.orDie, Effect.asVoid),
      })
    }),
  )
}
