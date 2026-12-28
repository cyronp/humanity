import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    UPDATE turn_usage SET model = COALESCE(
      (
        SELECT json_extract(messages.raw_json, '$.message.model')
        FROM messages
        WHERE messages.session_id = turn_usage.session_id
          AND messages.role = 'assistant'
          AND messages.created_at <= turn_usage.ended_at
          AND json_extract(messages.raw_json, '$.message.model') LIKE 'claude-%'
          AND json_extract(messages.raw_json, '$.parent_tool_use_id') IS NULL
        ORDER BY messages.created_at DESC
        LIMIT 1
      ),
      model
    )
    WHERE provider = 'claude-code'
  `
})
