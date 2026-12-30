import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const columns = yield* sql`SELECT name FROM pragma_table_info('proposed_changes')`
  // Leave pre-upgrade rows untouched. Their counts can still be read from the original hunks.
  if (!columns.some((column) => column.name === "counts_json")) {
    yield* sql`ALTER TABLE proposed_changes ADD COLUMN counts_json TEXT`
  }
})
