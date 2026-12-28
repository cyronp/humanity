import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { existsSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { baseLayer, tempDir } from "./helpers.ts"

const Pragma = Schema.Array(Schema.Record(Schema.String, Schema.Number))

describe("Database", () => {
  it.live("opens in WAL mode, syncing at checkpoints, with foreign keys enforced", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        const [mode] = yield* sql<{ journal_mode: string }>`PRAGMA journal_mode`
        assert.strictEqual(mode?.journal_mode, "wal")
        const value = (rows: unknown) =>
          Object.values(Schema.decodeUnknownSync(Pragma)(rows)[0] ?? {})[0]
        assert.strictEqual(value(yield* sql`PRAGMA synchronous`), 1)
        assert.strictEqual(value(yield* sql`PRAGMA foreign_keys`), 1)
      }).pipe(Effect.provide(baseLayer(home)))
    }),
  )

  const open = (home: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* sql`SELECT 1`
    }).pipe(Effect.provide(baseLayer(home)))

  const backups = (home: string) =>
    existsSync(join(home, "backups")) ? readdirSync(join(home, "backups")) : []

  const onDatabase = <A>(path: string, use: (database: DatabaseSync) => A): A => {
    const database = new DatabaseSync(path)
    try {
      return use(database)
    } finally {
      database.close()
    }
  }

  it.live("backs up an older database before updating it, and only then", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const path = join(home, "humanity.db")
      yield* open(home)
      yield* open(home)
      assert.deepStrictEqual(backups(home), [], "a new or current database needs none")

      onDatabase(path, (database) => {
        database.exec("CREATE TABLE kept (note TEXT); INSERT INTO kept VALUES ('mine')")
        database.exec("DELETE FROM effect_sql_migrations WHERE migration_id = 1")
      })
      yield* open(home)
      assert.deepStrictEqual(backups(home), [], "the newest migration is what counts")

      onDatabase(path, (database) => {
        database.exec(
          "DELETE FROM effect_sql_migrations WHERE migration_id = (SELECT MAX(migration_id) FROM effect_sql_migrations)",
        )
      })
      yield* Effect.exit(open(home))
      const [name, ...more] = backups(home)
      assert.deepStrictEqual(more, [])
      const note = onDatabase(join(home, "backups", name ?? "", "humanity.db"), (database) =>
        database.prepare("SELECT note FROM kept").get(),
      )
      assert.strictEqual(note?.["note"], "mine")
    }),
  )

  it.live("gives past Claude Code turns the model that really answered", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* open(home)
      const path = join(home, "humanity.db")
      onDatabase(path, (database) => {
        const at = (minute: number) => `2026-11-20T10:0${minute}:00.000Z`
        database.exec(`
          DELETE FROM effect_sql_migrations WHERE migration_id >= 48;
          INSERT INTO projects (id, name, local_path, default_branch, created_at)
            VALUES ('p', 'app', '/work/app', 'main', '${at(0)}');
          INSERT INTO sessions (id, project_id, title, branch, worktree_path, status, created_at, updated_at)
            VALUES ('s', 'p', 'A thread', 'main', '/work/app', 'idle', '${at(0)}', '${at(0)}');
        `)
        const message = database.prepare(
          "INSERT INTO messages (id, session_id, role, normalized_json, raw_json, created_at) VALUES (?, 's', 'assistant', '{}', ?, ?)",
        )
        const reply = (id: string, minute: number, model: string, parent: string | null = null) =>
          message.run(
            id,
            JSON.stringify({ message: { model }, parent_tool_use_id: parent }),
            at(minute),
          )
        reply("m1", 1, "claude-opus-5-5")
        reply("m2", 3, "claude-opus-5-6")
        reply("m3", 4, "claude-haiku-5-5", "toolu_1")
        reply("m4", 4, "<synthetic>")
        const turn = database.prepare(
          "INSERT INTO turn_usage VALUES (?, ?, 'p', ?, '', ?, 1, 1, 0, 0, NULL, 1, 0, ?)",
        )
        turn.run("t1", "s", "claude-code", "opus", at(2))
        turn.run("t2", "s", "claude-code", "opus", at(5))
        turn.run("t3", "gone", "claude-code", "opus", at(5))
        turn.run("t4", "s", "codex", "gpt-6-luna", at(5))
      })
      yield* open(home)
      const models = onDatabase(path, (database) =>
        database
          .prepare("SELECT model FROM turn_usage ORDER BY id")
          .all()
          .map((row) => row["model"]),
      )
      assert.deepStrictEqual(models, ["claude-opus-5-5", "claude-opus-5-6", "opus", "gpt-6-luna"])
    }),
  )

  it.live("still opens when the backup cannot be written", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* open(home)
      onDatabase(join(home, "humanity.db"), (database) => {
        database.exec("DROP TABLE effect_sql_migrations")
        const tables = database
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
          )
          .all()
        database.exec("PRAGMA foreign_keys = OFF")
        for (const table of tables) database.exec(`DROP TABLE IF EXISTS "${String(table["name"])}"`)
      })
      writeFileSync(join(home, "backups"), "not a folder")
      yield* open(home)
    }),
  )
})
