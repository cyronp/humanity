import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE sessions ADD COLUMN pinned_at TEXT`
  yield* sql`ALTER TABLE sessions ADD COLUMN archived_at TEXT`
  yield* sql`
    CREATE TABLE session_notes (
      session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `
  yield* sql`
    CREATE TABLE status_spans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT
    )
  `
  yield* sql`CREATE INDEX status_spans_session ON status_spans(session_id, started_at)`
  yield* sql`CREATE INDEX status_spans_started ON status_spans(started_at)`
  yield* sql`
    INSERT INTO status_spans (session_id, project_id, status, started_at)
    SELECT id, project_id, status, updated_at FROM sessions WHERE status != 'ended'
  `
})
