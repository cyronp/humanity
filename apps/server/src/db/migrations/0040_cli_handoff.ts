import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE sessions ADD COLUMN cli_since TEXT`
  yield* sql`ALTER TABLE sessions ADD COLUMN cli_cursor TEXT`
})
