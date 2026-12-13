import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE terminal_commands (
      id TEXT PRIMARY KEY,
      terminal_id TEXT NOT NULL,
      session_id TEXT,
      project_id TEXT,
      command TEXT NOT NULL,
      cwd TEXT NOT NULL,
      exit_code INTEGER,
      started_at TEXT NOT NULL,
      finished_at TEXT
    )
  `
  yield* sql`CREATE INDEX terminal_commands_project ON terminal_commands(project_id, started_at)`
  yield* sql`CREATE INDEX terminal_commands_session ON terminal_commands(session_id, started_at)`
})
