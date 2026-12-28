import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE cli_usage (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      folder TEXT,
      model TEXT,
      input_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      cache_read_tokens INTEGER NOT NULL,
      cache_creation_tokens INTEGER NOT NULL,
      turns INTEGER NOT NULL,
      ended_at TEXT NOT NULL
    )
  `
  yield* sql`CREATE INDEX cli_usage_ended ON cli_usage(ended_at)`
  yield* sql`
    CREATE TABLE cli_usage_files (
      path TEXT PRIMARY KEY,
      size INTEGER NOT NULL,
      mtime REAL NOT NULL,
      read_to INTEGER NOT NULL,
      state_json TEXT NOT NULL
    )
  `
})
