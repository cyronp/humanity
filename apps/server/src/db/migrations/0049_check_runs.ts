import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS check_runs (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
      trigger TEXT NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      revision_json TEXT,
      final_revision_json TEXT,
      suites_json TEXT NOT NULL,
      results_json TEXT NOT NULL DEFAULT '[]'
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS check_runs_session ON check_runs(session_id)`
  yield* sql`
    CREATE TABLE IF NOT EXISTS proof_requirements (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      suite TEXT,
      image_id TEXT,
      reviewed_at TEXT,
      fingerprint TEXT
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS proof_requirements_session ON proof_requirements(session_id)`
})
