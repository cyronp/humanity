import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE queued_messages ADD COLUMN position INTEGER NOT NULL DEFAULT 0`
  yield* sql`ALTER TABLE queued_messages ADD COLUMN send_at TEXT`
  yield* sql`UPDATE queued_messages SET position = rowid`
})
