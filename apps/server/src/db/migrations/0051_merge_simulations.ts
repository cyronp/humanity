import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS merge_simulations (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      target_branch TEXT NOT NULL,
      target_commit TEXT NOT NULL,
      target_uncommitted_json TEXT NOT NULL DEFAULT '[]',
      branches_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL,
      steps_json TEXT NOT NULL DEFAULT '[]',
      baseline_json TEXT NOT NULL DEFAULT '[]',
      suites_json TEXT NOT NULL DEFAULT '[]',
      combinations_json TEXT NOT NULL DEFAULT '[]',
      error TEXT,
      started_at TEXT NOT NULL,
      ended_at TEXT
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS merge_simulations_project ON merge_simulations(project_id)`
})
