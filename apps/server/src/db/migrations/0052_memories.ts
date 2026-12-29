import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      statement TEXT NOT NULL,
      rationale TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      superseded_by TEXT REFERENCES memories(id) ON DELETE SET NULL,
      providers_json TEXT,
      source_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS memories_project ON memories(project_id)`
  yield* sql`
    CREATE TABLE IF NOT EXISTS memory_exclusions (
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      memory_id TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
      PRIMARY KEY (session_id, memory_id)
    )
  `
  yield* sql`
    CREATE TABLE IF NOT EXISTS memory_deliveries (
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      message_id TEXT,
      provider TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS memory_deliveries_session ON memory_deliveries(session_id)`
  yield* sql`
    CREATE TABLE IF NOT EXISTS architecture_decisions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      rationale TEXT NOT NULL DEFAULT '',
      decided_at TEXT NOT NULL,
      superseded_by TEXT REFERENCES architecture_decisions(id) ON DELETE SET NULL,
      memory_id TEXT REFERENCES memories(id) ON DELETE SET NULL,
      source_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `
  yield* sql`
    CREATE INDEX IF NOT EXISTS architecture_decisions_project ON architecture_decisions(project_id)
  `
})
