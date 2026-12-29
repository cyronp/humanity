import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS captures (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      pair_id TEXT NOT NULL,
      role TEXT NOT NULL,
      label TEXT NOT NULL,
      frame_json TEXT NOT NULL,
      manual INTEGER NOT NULL DEFAULT 0,
      masks_json TEXT NOT NULL DEFAULT '[]',
      console_errors INTEGER NOT NULL DEFAULT 0,
      network_errors INTEGER NOT NULL DEFAULT 0,
      media_type TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS captures_session ON captures(session_id)`
  yield* sql`
    CREATE TABLE IF NOT EXISTS visual_flows (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS visual_flows_session ON visual_flows(session_id)`
  yield* sql`
    CREATE TABLE IF NOT EXISTS visual_flow_results (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      flow_id TEXT NOT NULL REFERENCES visual_flows(id) ON DELETE CASCADE,
      viewport TEXT NOT NULL,
      outcome TEXT NOT NULL,
      step INTEGER,
      detail TEXT NOT NULL,
      capture_id TEXT REFERENCES captures(id) ON DELETE SET NULL,
      console_errors INTEGER NOT NULL DEFAULT 0,
      network_errors INTEGER NOT NULL DEFAULT 0,
      fingerprint TEXT,
      created_at TEXT NOT NULL
    )
  `
  yield* sql`
    CREATE INDEX IF NOT EXISTS visual_flow_results_session ON visual_flow_results(session_id)
  `
})
