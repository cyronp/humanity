import { assert, describe, it } from "@effect/vitest"
import { SessionId } from "@humanity/contracts"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { compactRawAnchor, forkPoint } from "../src/agent/forkPoint.ts"
import { compactDatabase, reclaimSpaceOnce } from "../src/db/maintenance.ts"
import { SessionRepo } from "../src/db/SessionRepo.ts"
import { baseLayer, tempDir } from "./helpers.ts"

describe("DatabaseMaintenance & raw_json compaction", () => {
  it("compactRawAnchor preserves Claude and Codex fork anchors and drops bulky payloads", () => {
    const bigText = "x".repeat(20_000)

    const claudeRaw = {
      type: "assistant",
      uuid: "u-claude-1",
      parent_tool_use_id: null,
      message: {
        role: "assistant",
        content: [{ type: "text", text: bigText }],
        usage: { input_tokens: 1000, output_tokens: 500 },
      },
    }
    const claudeCompact = compactRawAnchor(claudeRaw)
    assert.deepStrictEqual(claudeCompact, {
      type: "assistant",
      uuid: "u-claude-1",
      parent_tool_use_id: null,
    })
    assert.deepStrictEqual(
      forkPoint({
        provider: "claude-code",
        sdkSessionId: "sdk-1",
        newestFirst: [{ id: "m1", role: "assistant", raw: claudeCompact }],
        switchedSince: false,
      }),
      { _tag: "Native", at: "u-claude-1" },
    )

    // Subagent messages and result messages are not fork anchors.
    assert.strictEqual(
      compactRawAnchor({
        type: "assistant",
        uuid: "u-sub",
        parent_tool_use_id: "toolu_1",
        message: { content: [{ type: "text", text: bigText }] },
      }),
      undefined,
    )
    assert.strictEqual(compactRawAnchor({ type: "result", result: bigText }), undefined)

    // Codex turn/completed keeps only turn.id.
    const codexRaw = {
      type: "codex",
      method: "turn/completed",
      params: {
        threadId: "t1",
        turn: { id: "turn-42", items: [{ text: bigText }], status: "completed" },
      },
    }
    const codexCompact = compactRawAnchor(codexRaw)
    assert.deepStrictEqual(codexCompact, {
      type: "codex",
      method: "turn/completed",
      params: { turn: { id: "turn-42" } },
    })
    assert.deepStrictEqual(
      forkPoint({
        provider: "codex",
        sdkSessionId: "sdk-2",
        newestFirst: [{ id: "m2", role: "result", raw: codexCompact }],
        switchedSince: false,
      }),
      { _tag: "Native", at: "turn-42" },
    )

    assert.strictEqual(
      compactRawAnchor({
        type: "codex",
        method: "item/completed",
        params: { item: { text: bigText } },
      }),
      undefined,
    )
  })

  it.live("SessionRepo.insertMessage stores compacted raw_json while preserving fork anchors", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        const repo = yield* SessionRepo
        const now = "2026-11-20T10:00:00.000Z"

        yield* sql`
          INSERT INTO projects (id, name, local_path, default_branch, created_at)
          VALUES ('p1', 'app', '/work/app', 'main', ${now})
        `
        yield* sql`
          INSERT INTO sessions (id, project_id, title, branch, worktree_path, status, created_at, updated_at)
          VALUES ('s1', 'p1', 'Thread', 'main', '/work/app', 'idle', ${now}, ${now})
        `

        const hugeClaude = {
          type: "assistant",
          uuid: "uuid-live-1",
          parent_tool_use_id: null,
          message: { content: [{ type: "text", text: "a".repeat(30_000) }] },
        }
        yield* repo.insertMessage(
          {
            id: "m1",
            sessionId: SessionId.make("s1"),
            content: {
              _tag: "assistant",
              blocks: [{ _tag: "text", text: "hello" }],
              parentToolUseId: null,
            },
            createdAt: now,
          },
          hugeClaude,
        )
        yield* repo.insertMessage(
          {
            id: "m2",
            sessionId: SessionId.make("s1"),
            content: {
              _tag: "result",
              subtype: "success",
              text: "done",
              isError: false,
              durationMs: 10,
              numTurns: 1,
              costUsd: 0,
              usage: {
                inputTokens: 0,
                outputTokens: 0,
                cacheReadTokens: 0,
                cacheCreationTokens: 0,
              },
            },
            createdAt: "2026-11-20T10:01:00.000Z",
          },
          { type: "result", subtype: "success", result: "b".repeat(30_000) },
        )

        const rows = yield* sql<{ readonly id: string; readonly raw_json: string | null }>`
          SELECT id, raw_json FROM messages WHERE session_id = 's1' ORDER BY id
        `
        assert.strictEqual(rows.length, 2)
        const storedAnchor = rows[0]?.raw_json ?? ""
        assert.isTrue(storedAnchor.length > 0 && storedAnchor.length < 120)
        assert.strictEqual(rows[1]?.raw_json, null)

        const rawBefore = yield* repo.rawBefore("s1", undefined, 10)
        assert.deepStrictEqual(
          forkPoint({
            provider: "claude-code",
            sdkSessionId: "sdk-live",
            newestFirst: rawBefore,
            switchedSince: false,
          }),
          { _tag: "Native", at: "uuid-live-1" },
        )
      }).pipe(Effect.provide(SessionRepo.layer.pipe(Layer.provideMerge(baseLayer(home)))))
    }),
  )

  it.live("compactDatabase prunes ended/old-archived raw_json and shrinks legacy blobs", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        const now = new Date("2026-12-20T12:00:00.000Z")
        const oldArchive = "2026-10-01T12:00:00.000Z" // > 30 days old
        const recentArchive = "2026-12-10T12:00:00.000Z" // 10 days old
        const created = "2026-10-01T10:00:00.000Z"

        yield* sql`
          INSERT INTO projects (id, name, local_path, default_branch, created_at)
          VALUES ('p1', 'app', '/work/app', 'main', ${created})
        `
        yield* sql`
          INSERT INTO sessions (id, project_id, title, branch, worktree_path, status, archived_at, created_at, updated_at) VALUES
            ('s-ended', 'p1', 'Ended', 'main', '/work/app', 'ended', NULL, ${created}, ${created}),
            ('s-old-arch', 'p1', 'Old Archive', 'main', '/work/app', 'idle', ${oldArchive}, ${created}, ${created}),
            ('s-new-arch', 'p1', 'Recent Archive', 'main', '/work/app', 'idle', ${recentArchive}, ${created}, ${created}),
            ('s-active', 'p1', 'Active', 'main', '/work/app', 'idle', NULL, ${created}, ${created})
        `

        const legacyAnchor = JSON.stringify({
          type: "assistant",
          uuid: "u-legacy-keep",
          parent_tool_use_id: null,
          payload: "z".repeat(4_000),
        })
        const legacyNonAnchor = JSON.stringify({
          type: "result",
          payload: "w".repeat(4_000),
        })
        const smallAnchor = JSON.stringify({
          type: "assistant",
          uuid: "u-small",
          parent_tool_use_id: null,
        })

        yield* sql`
          INSERT INTO messages (id, session_id, role, normalized_json, raw_json, created_at) VALUES
            ('m-ended', 's-ended', 'assistant', '{}', ${legacyAnchor}, ${created}),
            ('m-old-arch', 's-old-arch', 'assistant', '{}', ${legacyAnchor}, ${created}),
            ('m-new-arch', 's-new-arch', 'assistant', '{}', ${smallAnchor}, ${created}),
            ('m-active-anchor', 's-active', 'assistant', '{}', ${legacyAnchor}, ${created}),
            ('m-active-nonanchor', 's-active', 'result', '{}', ${legacyNonAnchor}, ${created})
        `

        const stats = yield* compactDatabase(sql, { now, retentionDays: 30 })
        assert.strictEqual(stats.prunedEndedAndArchived, 2)
        assert.strictEqual(stats.compactedRawRows, 2)

        const rows = yield* sql<{ readonly id: string; readonly raw_json: string | null }>`
          SELECT id, raw_json FROM messages ORDER BY id
        `
        const byId = new Map(rows.map((row) => [row.id, row.raw_json]))

        assert.strictEqual(byId.get("m-ended"), null)
        assert.strictEqual(byId.get("m-old-arch"), null)
        assert.strictEqual(byId.get("m-new-arch"), smallAnchor)
        assert.strictEqual(byId.get("m-active-nonanchor"), null)
        assert.deepStrictEqual(JSON.parse(byId.get("m-active-anchor") ?? "null"), {
          type: "assistant",
          uuid: "u-legacy-keep",
          parent_tool_use_id: null,
        })
      }).pipe(Effect.provide(baseLayer(home)))
    }),
  )

  it.live("clears more rows than one step holds, then hands their space back", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        const at = "2026-12-01T10:00:00.000Z"
        const fill = (from: number, count: number) =>
          sql`
            WITH RECURSIVE n(i) AS (SELECT ${from} UNION ALL SELECT i + 1 FROM n WHERE i < ${from + count - 1})
            INSERT INTO messages (id, session_id, role, normalized_json, raw_json, created_at)
            SELECT 'm' || (100000 - i), CASE i % 2 WHEN 0 THEN 'ended' ELSE 'live' END, 'assistant', '{}',
              json_object('type', 'result', 'payload', hex(zeroblob(3000))), ${at}
            FROM n
          `
        const pragma = (name: string) =>
          sql
            .unsafe<Record<string, number>>(`PRAGMA ${name}`)
            .pipe(Effect.map((rows) => Object.values(rows[0] ?? {})[0] ?? 0))
        const ids = sql<{ readonly id: string }>`
          SELECT id FROM messages ORDER BY rowid
        `.pipe(Effect.map((rows) => rows.map((row) => row.id)))

        yield* sql`
          INSERT INTO projects (id, name, local_path, default_branch, created_at)
          VALUES ('p1', 'app', '/work/app', 'main', ${at})
        `
        yield* sql`
          INSERT INTO sessions (id, project_id, title, branch, worktree_path, status, created_at, updated_at) VALUES
            ('ended', 'p1', 'Ended', 'main', '/work/app', 'ended', ${at}, ${at}),
            ('live', 'p1', 'Live', 'main', '/work/app', 'idle', ${at}, ${at})
        `
        yield* fill(0, 1000)
        assert.isFalse(yield* reclaimSpaceOnce(sql))

        const stats = yield* compactDatabase(sql)
        assert.strictEqual(stats.prunedEndedAndArchived, 500)
        assert.strictEqual(stats.compactedRawRows, 500)
        const left = yield* sql`SELECT id FROM messages WHERE raw_json IS NOT NULL`
        assert.lengthOf(left, 0)

        const order = yield* ids
        const before = yield* pragma("page_count")
        assert.isTrue(yield* reclaimSpaceOnce(sql))
        assert.isBelow(yield* pragma("page_count"), before / 2)
        assert.strictEqual(yield* pragma("freelist_count"), 0)
        assert.deepStrictEqual(yield* ids, order)
        assert.isFalse(yield* reclaimSpaceOnce(sql))

        yield* fill(1000, 600)
        const grown = yield* pragma("page_count")
        const again = yield* compactDatabase(sql)
        assert.isAbove(again.freedPages, 200)
        assert.strictEqual(yield* pragma("freelist_count"), 0)
        assert.isAtMost(yield* pragma("page_count"), grown - again.freedPages)
      }).pipe(Effect.provide(baseLayer(home)))
    }),
  )
})
