import { Effect, Layer, Schedule } from "effect"
import { SqlClient } from "effect/sql"
import { pruneOrphans } from "./searchIndex.ts"
import { compactRawAnchor } from "../agent/forkPoint.ts"

export const DEFAULT_RAW_RETENTION_DAYS = 30
const RAW_COMPACT_THRESHOLD_BYTES = 512
const ROWS_PER_STEP = 100
const PAGES_PER_STEP = 200
const BETWEEN_STEPS = "10 millis"
const RECLAIM_MIN_FREE_PAGES = 500
const RECLAIM_MIN_FREE_SHARE = 0.2
const RECLAIM_MAX_KEPT_BYTES = 512 * 1024 * 1024
const INITIAL_DELAY = "60 seconds"
const MAINTENANCE_INTERVAL = "6 hours"

export interface CompactionStats {
  readonly prunedEndedAndArchived: number
  readonly compactedRawRows: number
  readonly freedPages: number
}

const pragmaNumber = (
  sql: SqlClient.SqlClient,
  query: Effect.Effect<ReadonlyArray<Record<string, unknown>>, unknown>,
): Effect.Effect<number> =>
  query.pipe(
    Effect.map((rows) => {
      const first = rows[0]
      if (first === undefined) return 0
      const value = Object.values(first)[0]
      return typeof value === "number" ? value : Number(value) || 0
    }),
    Effect.orElseSucceed(() => 0),
  )

const clearOldRaw = (sql: SqlClient.SqlClient, cutoffIso: string) =>
  Effect.gen(function* () {
    const sessions = yield* sql<{ readonly id: string }>`
      SELECT id FROM sessions
      WHERE status = 'ended' OR (archived_at IS NOT NULL AND archived_at < ${cutoffIso})
    `
    let cleared = 0
    for (const { id } of sessions) {
      while (true) {
        const rows = yield* sql<{ readonly id: string }>`
          SELECT id FROM messages
          WHERE session_id = ${id} AND raw_json IS NOT NULL
          LIMIT ${ROWS_PER_STEP}
        `
        if (rows.length === 0) break
        yield* sql`
          UPDATE messages SET raw_json = NULL
          WHERE ${sql.in(
            "id",
            rows.map((row) => row.id),
          )}
        `
        cleared += rows.length
        yield* Effect.sleep(BETWEEN_STEPS)
      }
    }
    return cleared
  })

const anchorOnly = (rawJson: string): string | null => {
  try {
    const anchor = compactRawAnchor(JSON.parse(rawJson))
    return anchor === undefined ? null : JSON.stringify(anchor)
  } catch {
    return null
  }
}

const shrinkOversizedRaw = (sql: SqlClient.SqlClient) =>
  Effect.gen(function* () {
    let shrunk = 0
    let after = 0
    while (true) {
      const rows = yield* sql<{ readonly row: number; readonly raw_json: string }>`
        SELECT rowid AS row, raw_json FROM messages
        WHERE rowid > ${after}
          AND raw_json IS NOT NULL
          AND octet_length(raw_json) > ${RAW_COMPACT_THRESHOLD_BYTES}
        ORDER BY rowid
        LIMIT ${ROWS_PER_STEP}
      `
      const last = rows.at(-1)
      if (last === undefined) return shrunk
      yield* Effect.forEach(
        rows,
        ({ row, raw_json }) =>
          sql`UPDATE messages SET raw_json = ${anchorOnly(raw_json)} WHERE rowid = ${row}`,
        { discard: true },
      ).pipe(sql.withTransaction)
      after = last.row
      shrunk += rows.length
      yield* Effect.sleep(BETWEEN_STEPS)
    }
  })

const INCREMENTAL = 2

const freePages = (sql: SqlClient.SqlClient) => pragmaNumber(sql, sql`PRAGMA freelist_count`)

const releaseFreePages = (sql: SqlClient.SqlClient) =>
  Effect.gen(function* () {
    if ((yield* pragmaNumber(sql, sql`PRAGMA auto_vacuum`)) !== INCREMENTAL) return 0
    let released = 0
    let free = yield* freePages(sql)
    while (free > 0) {
      yield* sql`PRAGMA incremental_vacuum(${sql.literal(String(PAGES_PER_STEP))})`
      const left = yield* freePages(sql)
      if (left >= free) break
      released += free - left
      free = left
      yield* Effect.sleep(BETWEEN_STEPS)
    }
    return released
  })

export const compactDatabase = (
  sql: SqlClient.SqlClient,
  options?: {
    readonly now?: Date | undefined
    readonly retentionDays?: number | undefined
  },
): Effect.Effect<CompactionStats> =>
  Effect.gen(function* () {
    const now = options?.now ?? new Date()
    const retentionDays = options?.retentionDays ?? DEFAULT_RAW_RETENTION_DAYS
    const cutoffIso = new Date(now.getTime() - retentionDays * 86_400_000).toISOString()

    const prunedEndedAndArchived = yield* clearOldRaw(sql, cutoffIso).pipe(
      Effect.orElseSucceed(() => 0),
    )
    const compactedRawRows = yield* shrinkOversizedRaw(sql).pipe(Effect.orElseSucceed(() => 0))
    const freedPages = yield* releaseFreePages(sql).pipe(Effect.orElseSucceed(() => 0))
    yield* sql`PRAGMA wal_checkpoint(PASSIVE)`.pipe(Effect.ignore)
    yield* sql`PRAGMA optimize`.pipe(Effect.ignore)

    return { prunedEndedAndArchived, compactedRawRows, freedPages } satisfies CompactionStats
  })

export const reclaimSpaceOnce = (sql: SqlClient.SqlClient): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    if ((yield* pragmaNumber(sql, sql`PRAGMA auto_vacuum`)) === INCREMENTAL) return false
    const free = yield* freePages(sql)
    const pages = yield* pragmaNumber(sql, sql`PRAGMA page_count`)
    const pageSize = yield* pragmaNumber(sql, sql`PRAGMA page_size`)
    if (free < RECLAIM_MIN_FREE_PAGES || free < pages * RECLAIM_MIN_FREE_SHARE) return false
    if ((pages - free) * pageSize > RECLAIM_MAX_KEPT_BYTES) return false
    yield* sql`PRAGMA auto_vacuum = INCREMENTAL`
    yield* sql`VACUUM`
    yield* sql`PRAGMA wal_checkpoint(TRUNCATE)`
    yield* Effect.logInfo("Reclaimed free space in the database", { free, pages })
    return true
  }).pipe(
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning("Could not reclaim free space in the database", String(error)),
        false,
      ),
    ),
  )

export const DatabaseMaintenance = {
  background: Layer.effectDiscard(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const runOnce = compactDatabase(sql).pipe(
        Effect.tap((stats) =>
          stats.prunedEndedAndArchived > 0 || stats.compactedRawRows > 0 || stats.freedPages > 0
            ? Effect.logInfo("Compacted SQLite database", stats)
            : Effect.void,
        ),
        Effect.ignore,
      )
      yield* Effect.sleep(INITIAL_DELAY).pipe(
        Effect.andThen(pruneOrphans(sql).pipe(Effect.ignore)),
        Effect.andThen(runOnce.pipe(Effect.repeat(Schedule.spaced(MAINTENANCE_INTERVAL)))),
        Effect.forkScoped,
      )
    }),
  ),
}
