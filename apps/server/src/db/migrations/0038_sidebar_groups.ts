import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE sidebar_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT,
      position INTEGER NOT NULL,
      created_at TEXT NOT NULL
    )
  `
  yield* sql`ALTER TABLE sessions ADD COLUMN sidebar_group_id TEXT`
})
