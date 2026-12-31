import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS scheduled_tasks (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT,
      effort TEXT,
      autonomy TEXT NOT NULL,
      worktree INTEGER NOT NULL,
      repeat TEXT,
      next_run_at TEXT,
      last_run_at TEXT,
      last_session_id TEXT,
      problem TEXT,
      created_at TEXT NOT NULL
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS scheduled_tasks_next ON scheduled_tasks(next_run_at)`
})
