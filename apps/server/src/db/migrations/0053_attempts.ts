import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS attempts (
      session_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      group_id TEXT,
      kind TEXT NOT NULL,
      provider TEXT NOT NULL,
      requested_model TEXT,
      model TEXT,
      effort TEXT,
      category TEXT NOT NULL,
      category_edited INTEGER NOT NULL DEFAULT 0,
      required_json TEXT NOT NULL DEFAULT '[]',
      submitted_at TEXT NOT NULL,
      turn_ended_at TEXT,
      next_at TEXT,
      moved_at TEXT,
      first_fingerprint TEXT,
      first_results_json TEXT NOT NULL DEFAULT '{}',
      first_at TEXT,
      verified_at TEXT,
      waiting_ms INTEGER NOT NULL DEFAULT 0,
      excluded INTEGER NOT NULL DEFAULT 0
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS attempts_project ON attempts(project_id)`
  yield* sql`CREATE INDEX IF NOT EXISTS attempts_group ON attempts(group_id)`
  const columns = yield* sql`SELECT name FROM pragma_table_info('arena_groups')`
  if (!columns.some((column) => column["name"] === "undone_at")) {
    yield* sql`ALTER TABLE arena_groups ADD COLUMN undone_at TEXT`
  }
})
