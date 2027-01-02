import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS presets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      icon TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      skills_json TEXT NOT NULL DEFAULT '[]',
      servers_json TEXT NOT NULL DEFAULT '[]',
      instructions TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    )
  `
  const sessions = yield* sql`SELECT name FROM pragma_table_info('sessions')`
  if (!sessions.some((column) => column.name === "preset_json")) {
    yield* sql`ALTER TABLE sessions ADD COLUMN preset_json TEXT`
  }
  const tasks = yield* sql`SELECT name FROM pragma_table_info('scheduled_tasks')`
  if (!tasks.some((column) => column.name === "preset_id")) {
    yield* sql`ALTER TABLE scheduled_tasks ADD COLUMN preset_id TEXT`
  }
})
