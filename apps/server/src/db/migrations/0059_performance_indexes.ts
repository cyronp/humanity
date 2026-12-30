import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`CREATE INDEX IF NOT EXISTS sessions_updated ON sessions(updated_at DESC)`
  yield* sql`CREATE INDEX IF NOT EXISTS sessions_status ON sessions(status)`
  yield* sql`CREATE INDEX IF NOT EXISTS proposed_changes_pending ON proposed_changes(status) WHERE status = 'pending'`
  yield* sql`CREATE INDEX IF NOT EXISTS confirmations_pending ON confirmations(status) WHERE status = 'pending'`
  yield* sql`CREATE INDEX IF NOT EXISTS status_spans_open ON status_spans(session_id, id DESC) WHERE ended_at IS NULL`
  yield* sql`CREATE INDEX IF NOT EXISTS turn_usage_session ON turn_usage(session_id)`
  yield* sql`CREATE INDEX IF NOT EXISTS turn_usage_project_ended ON turn_usage(project_id, ended_at)`
  yield* sql`CREATE INDEX IF NOT EXISTS tool_calls_session_tool ON tool_calls(session_id, tool_name) WHERE parent_tool_use_id IS NULL`
  yield* sql`CREATE INDEX IF NOT EXISTS messages_session_role ON messages(session_id, role)`
})
