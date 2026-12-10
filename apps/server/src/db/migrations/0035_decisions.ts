import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE decisions (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      tool_use_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      summary TEXT NOT NULL,
      decision TEXT NOT NULL,
      decided_by TEXT NOT NULL,
      autonomy TEXT NOT NULL,
      sensitive_path TEXT,
      message TEXT,
      created_at TEXT NOT NULL
    )
  `
  yield* sql`CREATE INDEX decisions_session ON decisions(session_id, created_at)`
  yield* sql`CREATE INDEX decisions_project ON decisions(project_id, created_at)`
  yield* sql`CREATE INDEX decisions_created ON decisions(created_at)`
})
