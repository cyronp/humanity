import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS investigations (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      suite TEXT NOT NULL,
      command TEXT NOT NULL,
      state TEXT NOT NULL,
      probes_json TEXT NOT NULL DEFAULT '[]',
      last_pass TEXT,
      first_fail TEXT,
      conclusive INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      started_at TEXT NOT NULL,
      ended_at TEXT
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS investigations_session ON investigations(session_id)`
})
