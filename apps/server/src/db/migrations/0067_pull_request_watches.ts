import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS pull_request_watches (
      session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
      target_json TEXT NOT NULL,
      number INTEGER NOT NULL,
      until TEXT NOT NULL,
      asked_at TEXT NOT NULL,
      comments INTEGER NOT NULL,
      failures INTEGER NOT NULL DEFAULT 0,
      told_of TEXT
    )
  `
})
