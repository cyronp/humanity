import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** The tools became optional, some of them off. Whoever used one of those already keeps it on. */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const used = yield* sql<Readonly<Record<string, number>>>`
    SELECT
      EXISTS (SELECT 1 FROM memories) OR EXISTS (SELECT 1 FROM architecture_decisions) AS memory,
      EXISTS (SELECT 1 FROM sessions WHERE group_id IS NOT NULL) AS arena,
      EXISTS (SELECT 1 FROM captures) OR EXISTS (SELECT 1 FROM visual_flows) AS "visualChecks",
      EXISTS (SELECT 1 FROM merge_simulations) AS "mergeTools",
      EXISTS (SELECT 1 FROM preferences WHERE key = 'model_intelligence') AS outcomes,
      EXISTS (SELECT 1 FROM bookmarks) OR EXISTS (SELECT 1 FROM prompt_templates) AS library
  `
  const kept = Object.entries(used[0] ?? {}).flatMap(([tool, found]) =>
    found === 1 ? [[tool, true] as const] : [],
  )
  if (kept.length === 0) return
  yield* sql`
    INSERT INTO preferences (key, value_json)
    VALUES ('workflow', ${JSON.stringify(Object.fromEntries(kept))})
    ON CONFLICT (key) DO NOTHING
  `
})
