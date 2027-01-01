import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { MemoryService } from "../src/services/MemoryService.ts"
import { baseLayer, tempDir } from "./helpers.ts"

const AT = "2026-01-01T12:00:00.000Z"

const fill = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    INSERT INTO projects (id, name, local_path, default_branch, created_at)
    VALUES ('p', 'acme', '/acme', 'main', ${AT})
  `
  const rule = (id: string, project: string | null, state: string, rationale = "") =>
    sql`INSERT INTO memories ${sql.insert({
      id,
      project_id: project,
      category: "convention",
      statement: id,
      rationale,
      state,
      source_json: "{}",
      created_at: AT,
      updated_at: AT,
    })}`
  yield* rule("Use npm", "p", "approved", "pnpm broke\nthe build")
  yield* rule("Be brief", null, "approved")
  yield* rule("Turned down", "p", "suggested")
  yield* rule("Turned off", "p", "disabled")
  const decision = (id: string, memory: string | null, by: string | null) =>
    sql`INSERT INTO architecture_decisions ${sql.insert({
      id,
      project_id: "p",
      title: id,
      decided_at: AT,
      superseded_by: by,
      memory_id: memory,
      source_json: "{}",
      updated_at: AT,
    })}`
  yield* decision("Keep SQLite", null, null)
  yield* decision("Keep Postgres", null, "Keep SQLite")
  yield* decision("Use npm too", "Use npm", null)
})

describe("what earlier versions kept", () => {
  it.live("is handed back by project, each once and only what was in use", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const memory = yield* MemoryService
        assert.isNull(yield* memory.exportAll)
        yield* fill
        assert.strictEqual(
          yield* memory.exportAll,
          "## Every project\n\n- Be brief\n\n## acme\n\n- Use npm\n  pnpm broke the build\n- Keep SQLite\n",
        )
      }).pipe(Effect.provide(Layer.provideMerge(MemoryService.layer, baseLayer(home))))
    }),
  )
})
