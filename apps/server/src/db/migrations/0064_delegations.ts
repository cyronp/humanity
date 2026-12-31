import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const columns = yield* sql<{ readonly name: string }>`PRAGMA table_info(queued_messages)`
  if (!columns.some((column) => column.name === "after_json"))
    yield* sql`ALTER TABLE queued_messages ADD COLUMN after_json TEXT`
  yield* sql`CREATE TABLE IF NOT EXISTS delegations (
    child_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    parent_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    notify INTEGER NOT NULL,
    owed INTEGER NOT NULL,
    place_json TEXT
  )`
  yield* sql`CREATE INDEX IF NOT EXISTS delegations_parent ON delegations(parent_id)`
})
