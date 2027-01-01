import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const columns = yield* sql`SELECT name FROM pragma_table_info('turn_changes')`
  if (!columns.some((column) => column.name === "tests_changed")) {
    yield* sql`ALTER TABLE turn_changes ADD COLUMN tests_changed INTEGER NOT NULL DEFAULT 0`
  }
})
