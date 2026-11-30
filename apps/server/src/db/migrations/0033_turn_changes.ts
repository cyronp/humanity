import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE turn_changes (
      message_id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      start_commit TEXT NOT NULL,
      end_commit TEXT NOT NULL,
      folder TEXT NOT NULL,
      files INTEGER NOT NULL,
      additions INTEGER NOT NULL,
      deletions INTEGER NOT NULL,
      created_at TEXT NOT NULL
    )
  `
  yield* sql`CREATE INDEX turn_changes_session ON turn_changes(session_id)`
})
