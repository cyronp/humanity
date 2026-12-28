import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE ready_merges (
      target TEXT PRIMARY KEY,
      target_json TEXT NOT NULL,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      method TEXT NOT NULL,
      head_sha TEXT NOT NULL,
      asked_at TEXT NOT NULL
    )
  `
  yield* sql`ALTER TABLE sessions ADD COLUMN archived_for TEXT`
})
