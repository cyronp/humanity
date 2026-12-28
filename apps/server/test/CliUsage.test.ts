import { assert, describe, it } from "@effect/vitest"
import { totalTokens } from "@humanity/contracts"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { appendFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { pathToFileURL } from "node:url"
import { Antigravity } from "../src/antigravity/Antigravity.ts"
import { ClaudeCode, ClaudeProbeFailed } from "../src/claude/ClaudeCode.ts"
import { Codex } from "../src/codex/Codex.ts"
import { UsageRepo } from "../src/db/UsageRepo.ts"
import { CliUsage } from "../src/services/CliUsage.ts"
import { baseLayer, tempDir } from "./helpers.ts"

const RANGE = {
  from: "2026-11-01T00:00:00.000Z",
  to: "2026-12-01T00:00:00.000Z",
  utcOffsetMinutes: 0,
}
const SECONDS = Date.parse("2026-11-20T10:00:00.000Z") / 1_000

const homesIn = (home: string) => ({
  claude: join(home, "cli", "claude"),
  codex: join(home, "cli", "codex"),
  gemini: join(home, "cli", "gemini"),
})

const layer = (home: string) => {
  const homes = homesIn(home)
  const providers = Layer.mergeAll(
    ClaudeCode.layerTest(Effect.fail(new ClaudeProbeFailed({ reason: "unused" })), {
      configDir: homes.claude,
    }),
    Layer.effect(
      Codex,
      Effect.map(Codex, (codex) => ({ ...codex, home: homes.codex })),
    ).pipe(Layer.provide(Codex.layerTest())),
    Layer.effect(
      Antigravity,
      Effect.map(Antigravity, (antigravity) => ({ ...antigravity, home: homes.gemini })),
    ).pipe(Layer.provide(Antigravity.layerTest())),
  )
  return CliUsage.layer.pipe(
    Layer.provideMerge(UsageRepo.layer),
    Layer.provide(providers),
    Layer.provideMerge(baseLayer(home)),
  )
}

const jsonl = (lines: ReadonlyArray<unknown>) =>
  lines.map((line) => `${JSON.stringify(line)}\n`).join("")

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

const claudeLine = (
  id: string,
  options: {
    readonly session?: string
    readonly entrypoint?: string
    readonly output?: number
    readonly stop?: string | null
    readonly cwd?: string
    readonly model?: string
  } = {},
) => ({
  type: "assistant",
  sessionId: options.session ?? "talk",
  timestamp: "2026-11-20T10:00:00.000Z",
  entrypoint: options.entrypoint ?? "cli",
  cwd: options.cwd ?? "/work/app",
  message: {
    id,
    model: options.model ?? "claude-opus-5-6",
    stop_reason: options.stop === undefined ? "end_turn" : options.stop,
    usage: {
      input_tokens: 10,
      output_tokens: options.output ?? 5,
      cache_read_input_tokens: 100,
      cache_creation_input_tokens: 20,
    },
  },
})

const codexCount = (timestamp: string, total: number, last: number) => ({
  type: "event_msg",
  timestamp,
  payload: {
    type: "token_count",
    info: {
      total_token_usage: { input_tokens: total, output_tokens: 0, total_tokens: total },
      last_token_usage: {
        input_tokens: last,
        cached_input_tokens: 4,
        output_tokens: 3,
        total_tokens: last + 3,
      },
    },
  },
})

const codexFile = (options: {
  readonly id: string
  readonly originator?: string
  readonly forkedFrom?: string
  readonly parent?: string
  readonly counts: ReadonlyArray<unknown>
}) =>
  jsonl([
    {
      type: "session_meta",
      timestamp: "2026-11-20T10:00:00.000Z",
      payload: {
        id: options.id,
        session_id: options.parent ?? options.id,
        cwd: "/work/api",
        originator: options.originator ?? "codex-tui",
        source: options.parent === undefined ? "cli" : { subagent: { other: "guardian" } },
        ...(options.forkedFrom === undefined ? {} : { forked_from_id: options.forkedFrom }),
      },
    },
    { type: "turn_context", timestamp: "", payload: { model: "gpt-6-luna", turn_id: "turn-1" } },
    ...options.counts,
  ])

const varint = (value: number): Array<number> =>
  value < 128 ? [value] : [(value % 128) + 128, ...varint(Math.floor(value / 128))]
const number = (field: number, value: number) => [...varint(field * 8), ...varint(value)]
const nested = (field: number, bytes: ReadonlyArray<number>) => [
  ...varint(field * 8 + 2),
  ...varint(bytes.length),
  ...bytes,
]
const text = (field: number, value: string) => nested(field, [...Buffer.from(value)])

const writeAntigravity = (path: string, folder: string) => {
  mkdirSync(dirname(path), { recursive: true })
  const database = new DatabaseSync(path)
  database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER, metadata BLOB);
    CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
    CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);
  `)
  const usage = (response: string) => [
    ...number(2, 1_000),
    ...number(3, 50),
    ...number(5, 300),
    ...text(11, response),
  ]
  const timed = [
    ...nested(4, usage("first")),
    ...nested(9, nested(4, number(1, SECONDS + 5))),
    ...text(19, "gemini-4-neon"),
  ]
  const untimed = nested(4, usage("second"))
  const step = database.prepare("INSERT INTO steps VALUES (?, ?, ?)")
  step.run(0, 14, Buffer.from(nested(1, number(1, SECONDS))))
  step.run(
    1,
    15,
    Buffer.from([...nested(1, number(1, SECONDS + 60)), ...nested(9, usage("second"))]),
  )
  const generation = database.prepare("INSERT INTO gen_metadata VALUES (?, ?)")
  generation.run(0, Buffer.from(nested(1, timed)))
  generation.run(1, Buffer.from(nested(1, untimed)))
  database
    .prepare("INSERT INTO trajectory_metadata_blob VALUES ('main', ?)")
    .run(
      Buffer.from([
        ...nested(1, text(1, pathToFileURL(folder).href)),
        ...nested(2, number(1, SECONDS)),
      ]),
    )
  database.close()
}

const read = Effect.gen(function* () {
  yield* (yield* CliUsage).sync
  return yield* (yield* UsageRepo).report(RANGE)
})

const addThread = (options: {
  readonly provider: string
  readonly conversation: string
  readonly path: string
}) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const at = "2026-11-20T09:00:00.000Z"
    yield* sql`
      INSERT INTO projects ${sql.insert({ id: "project", name: "app", local_path: options.path, default_branch: "main", created_at: at })}
    `
    yield* sql`
      INSERT INTO sessions ${sql.insert({
        id: "thread",
        project_id: "project",
        provider: options.provider,
        sdk_session_id: options.conversation,
        title: "A thread",
        branch: "main",
        worktree_path: options.path,
        status: "idle",
        created_at: at,
        updated_at: at,
      })}
    `
  })

describe("CLI usage", () => {
  it.live("counts each Claude Code reply once, and leaves out Humanity's own", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const logs = join(homesIn(home).claude, "projects", "app")
      write(
        join(logs, "talk.jsonl"),
        jsonl([
          { type: "user", message: { content: 'says "usage"' } },
          claudeLine("a", { stop: null, output: 1 }),
          claudeLine("a", { output: 5 }),
          claudeLine("b", { stop: "tool_use", cwd: "/work/app/src" }),
          claudeLine("mine", { entrypoint: "sdk-ts" }),
        ]) + '{"type":"assistant","usage" broken\n',
      )
      write(
        join(logs, "resumed.jsonl"),
        jsonl([claudeLine("a", { session: "resumed" }), claudeLine("c", { session: "resumed" })]),
      )
      yield* Effect.gen(function* () {
        const report = yield* read
        assert.strictEqual(totalTokens(report.totals), 3 * 135)
        assert.strictEqual(report.totals.outputTokens, 15)
        assert.strictEqual(report.totals.turns, 2)
        assert.strictEqual(report.threads, 2)
        assert.isTrue(report.cliCounted)
        assert.isNull(report.totals.costUsd)
        assert.deepStrictEqual(
          report.byModel.map((row) => row.model),
          ["claude-opus-5-6"],
        )
        assert.deepStrictEqual(
          report.byProject.map((row) => [row.projectId, row.folder]),
          [[null, "/work/app"]],
        )
      }).pipe(Effect.provide(layer(home)))
    }),
  )

  it.live("keeps a conversation in one folder when an agent of it worked in another", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const logs = join(homesIn(home).claude, "projects", "app")
      write(join(logs, "talk.jsonl"), jsonl([claudeLine("a"), claudeLine("b")]))
      write(
        join(logs, "talk", "subagents", "agent.jsonl"),
        jsonl([claudeLine("c", { cwd: "/work/app/assets" })]),
      )
      yield* Effect.gen(function* () {
        const report = yield* read
        assert.strictEqual(report.threads, 1)
        assert.deepStrictEqual(
          report.byProject.map((row) => [row.folder, totalTokens(row.amount)]),
          [["/work/app", 3 * 135]],
        )
      }).pipe(Effect.provide(layer(home)))
    }),
  )

  it.live("reads only what was added since, and keeps it once the log is gone", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const log = join(homesIn(home).claude, "projects", "app", "talk.jsonl")
      const second = JSON.stringify(claudeLine("b"))
      write(log, jsonl([claudeLine("a")]) + second.slice(0, 40))
      yield* Effect.gen(function* () {
        assert.strictEqual(totalTokens((yield* read).totals), 135)
        appendFileSync(log, `${second.slice(40)}\n`)
        assert.strictEqual(totalTokens((yield* read).totals), 270)
        assert.strictEqual(totalTokens((yield* read).totals), 270)
        rmSync(log)
        assert.strictEqual(totalTokens((yield* read).totals), 270)
      }).pipe(Effect.provide(layer(home)))
    }),
  )

  it.live("counts Codex by what each call added, without a fork's copied past", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const logs = join(homesIn(home).codex, "sessions", "2026")
      const counts = [
        codexCount("2026-11-20T10:00:10.000Z", 13, 10),
        codexCount("2026-11-20T10:00:11.000Z", 13, 10),
        codexCount("2026-11-20T10:00:20.000Z", 36, 20),
      ]
      write(join(logs, "main.jsonl"), codexFile({ id: "main", counts }))
      write(join(logs, "mine.jsonl"), codexFile({ id: "mine", originator: "humanity", counts }))
      write(
        join(logs, "fork.jsonl"),
        codexFile({
          id: "fork",
          parent: "main",
          forkedFrom: "main",
          counts: [
            codexCount("2026-11-20T10:00:00.001Z", 13, 10),
            codexCount("2026-11-20T10:00:30.000Z", 56, 40),
          ],
        }),
      )
      yield* Effect.gen(function* () {
        const report = yield* read
        assert.strictEqual(totalTokens(report.totals), 13 + 23 + 43)
        assert.strictEqual(report.totals.cacheReadTokens, 12)
        assert.strictEqual(report.totals.turns, 1)
        assert.strictEqual(report.threads, 1)
        assert.strictEqual(report.byModel[0]?.model, "gpt-6-luna")
      }).pipe(Effect.provide(layer(home)))
    }),
  )

  it.live("puts one model in one row, whoever ran it and however it is spelled", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const log = join(homesIn(home).claude, "projects", "app", "talk.jsonl")
      write(
        log,
        jsonl([
          claudeLine("a"),
          claudeLine("b", { model: "claude-opus-5-6[1m]" }),
          claudeLine("c", { model: "claude-opus-5-5" }),
        ]),
      )
      yield* Effect.gen(function* () {
        const usage = yield* UsageRepo
        const turn = {
          sessionId: "thread",
          projectId: "project",
          accountId: null,
          usage: { inputTokens: 1, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
          durationMs: 10,
          endedAt: "2026-11-20T11:00:00.000Z",
        }
        yield* usage.recordTurn({
          ...turn,
          id: "claude",
          provider: "claude-code",
          model: "claude-opus-5-6",
          costUsd: 0.5,
        })
        yield* usage.recordTurn({
          ...turn,
          id: "antigravity",
          provider: "antigravity",
          model: "claude-opus-5.6-thinking",
          costUsd: null,
        })
        yield* usage.recordTurn({
          ...turn,
          id: "haiku",
          provider: "claude-code",
          model: "claude-haiku-5-5",
          costUsd: 0.1,
        })
        const report = yield* read
        assert.deepStrictEqual(
          report.byModel.map((row) => [
            row.model,
            row.providers,
            totalTokens(row.amount),
            row.amount.costUsd,
          ]),
          [
            ["claude-opus-5-6", ["claude-code", "antigravity"], 272, null],
            ["claude-opus-5-5", ["claude-code"], 135, null],
            ["claude-haiku-5-5", ["claude-code"], 1, 0.1],
          ],
        )
      }).pipe(Effect.provide(layer(home)))
    }),
  )

  it.live("reads Antigravity's databases without leaving a file beside them", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const folder = join(home, "work", "site")
      const logs = join(homesIn(home).gemini, "antigravity-cli", "conversations")
      writeAntigravity(join(logs, "talk.db"), folder)
      writeAntigravity(join(logs, "mine.db"), folder)
      yield* Effect.gen(function* () {
        yield* addThread({ provider: "antigravity", conversation: "mine", path: home })
        const report = yield* read
        assert.strictEqual(totalTokens(report.totals), 2 * 1_350)
        assert.strictEqual(report.totals.turns, 1)
        assert.strictEqual(report.byModel[0]?.model, "gemini-4-neon")
        assert.strictEqual(report.bySession[0]?.cli?.folder, folder)
        assert.strictEqual(report.bySession[0]?.cli?.lastAt, "2026-11-20T10:01:00.000Z")
        assert.deepStrictEqual(readdirSync(logs).toSorted(), ["mine.db", "talk.db"])

        const sql = yield* SqlClient.SqlClient
        yield* sql`DELETE FROM sessions`
        writeAntigravity(join(logs, "other.db"), folder)
        const later = yield* read
        assert.strictEqual(totalTokens(later.totals), 4 * 1_350)
      }).pipe(Effect.provide(layer(home)))
    }),
  )

  it.live("adds CLI use to the thread and project it belongs to, not to their budgets", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const app = join(home, "work", "app")
      const logs = join(homesIn(home).claude, "projects", "app")
      write(join(logs, "talk.jsonl"), jsonl([claudeLine("a", { cwd: app })]))
      write(
        join(logs, "other.jsonl"),
        jsonl([claudeLine("b", { session: "other", cwd: join(app, "src") })]),
      )
      yield* Effect.gen(function* () {
        const usage = yield* UsageRepo
        yield* addThread({ provider: "claude-code", conversation: "talk", path: app })
        yield* usage.recordTurn({
          id: "turn",
          sessionId: "thread",
          projectId: "project",
          provider: "claude-code",
          accountId: null,
          model: "opus",
          usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0 },
          costUsd: 0.5,
          durationMs: 10,
          endedAt: "2026-11-20T11:00:00.000Z",
        })
        const report = yield* read
        assert.strictEqual(report.totals.costUsd, 0.5)
        assert.strictEqual(report.threads, 2)
        assert.deepStrictEqual(
          report.byProject.map((row) => [String(row.projectId), totalTokens(row.amount)]),
          [["project", 272]],
        )
        assert.isNull(report.byProject[0]?.amount.costUsd)
        assert.deepStrictEqual(
          report.bySession.map((row) => [row.sessionId, row.cli?.conversationId ?? null]),
          [
            ["thread", null],
            [null, "other"],
          ],
        )
        assert.strictEqual(totalTokens(yield* usage.sessionTotal("thread")), 2)
        const since = yield* usage.projectTotalSince("project", RANGE.from)
        assert.strictEqual(totalTokens(since), 2)
      }).pipe(Effect.provide(layer(home)))
    }),
  )
})
