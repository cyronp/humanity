import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS bookmarks (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      thread_title TEXT NOT NULL,
      kind TEXT NOT NULL,
      target_id TEXT NOT NULL,
      message_id TEXT,
      title TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (session_id, kind, target_id)
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS bookmarks_project ON bookmarks(project_id)`
  yield* sql`
    CREATE TABLE IF NOT EXISTS prompt_templates (
      id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      files_json TEXT NOT NULL DEFAULT '[]',
      model_json TEXT,
      updated_at TEXT NOT NULL
    )
  `
})
