import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS arena_groups (
      group_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      base_commit TEXT NOT NULL,
      base_branch TEXT,
      prompt TEXT NOT NULL,
      suites_json TEXT NOT NULL DEFAULT '[]',
      baseline_state TEXT NOT NULL DEFAULT 'idle',
      baseline_started_at TEXT,
      baseline_ended_at TEXT,
      baseline_results_json TEXT NOT NULL DEFAULT '[]',
      baseline_error TEXT,
      decision_json TEXT,
      created_at TEXT NOT NULL
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS arena_groups_project ON arena_groups(project_id)`
  yield* sql`
    CREATE TABLE IF NOT EXISTS arena_evaluations (
      session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
      group_id TEXT NOT NULL REFERENCES arena_groups(group_id) ON DELETE CASCADE,
      state TEXT NOT NULL DEFAULT 'idle',
      comparability TEXT NOT NULL DEFAULT 'comparable',
      comparability_note TEXT,
      revision_json TEXT,
      final_revision_json TEXT,
      baseline_tests_preserved INTEGER NOT NULL DEFAULT 0,
      tampered_paths_json TEXT NOT NULL DEFAULT '[]',
      started_at TEXT,
      ended_at TEXT,
      results_json TEXT NOT NULL DEFAULT '[]',
      error TEXT
    )
  `
  yield* sql`CREATE INDEX IF NOT EXISTS arena_evaluations_group ON arena_evaluations(group_id)`
})
