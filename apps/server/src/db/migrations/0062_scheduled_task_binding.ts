import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const columns = yield* sql`SELECT name FROM pragma_table_info('scheduled_tasks')`
  if (!columns.some((column) => column.name === "bind_to_session_id")) {
    yield* sql`ALTER TABLE scheduled_tasks ADD COLUMN bind_to_session_id TEXT`
  }
})
