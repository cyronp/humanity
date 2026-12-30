import { Effect, Layer, Schedule } from "effect"
import { SqlClient } from "effect/sql"
import { pruneOrphans } from "./searchIndex.ts"
import { compactRawAnchor } from "../agent/forkPoint.ts"

export const DEFAULT_RAW_RETENTION_DAYS = 30
const RAW_COMPACT_THRESHOLD_BYTES = 512
const RAW_COMPACT_BATCH = 500
const INCREMENTAL_VACUUM_PAGES = 200
const ONE_TIME_VACUUM_MIN_FREELIST = 500
const ONE_TIME_VACUUM_MAX_PAGES = 25_000
const INITIAL_DELAY = "60 seconds"
const MAINTENANCE_INTERVAL = "6 hours"

export interface CompactionStats {
  readonly prunedEndedAndArchived: number
  readonly compactedRawRows: number
  readonly vacuumed: "incremental" | "full" | "none"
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

/**
 * Reclaims space in SQLite without blocking active sessions:
 * 1. Clears raw_json from ended threads and archived threads older than retentionDays.
 * 2. Shrinks legacy oversized raw_json blobs on live threads down to minimal fork anchors.
 * 3. Runs incremental_vacuum (or upgrades small fragmented DBs to INCREMENTAL mode),
 *    passive WAL checkpoint, and PRAGMA optimize.
 */
export const compactDatabase = (
  sql: SqlClient.SqlClient,
  options?: {
    readonly now?: Date | undefined
    readonly retentionDays?: number | undefined
    readonly maxCompactRows?: number | undefined
  },
): Effect.Effect<CompactionStats> =>
  Effect.gen(function* () {
    const now = options?.now ?? new Date()
    const retentionDays = options?.retentionDays ?? DEFAULT_RAW_RETENTION_DAYS
    const maxCompactRows = options?.maxCompactRows ?? RAW_COMPACT_BATCH
    const cutoffIso = new Date(now.getTime() - retentionDays * 86_400_000).toISOString()

    // 1. Prune raw_json on ended sessions and old archived sessions.
    const toPrune = yield* sql<{ readonly count: number }>`
      SELECT COUNT(*) AS count
      FROM messages
      WHERE raw_json IS NOT NULL
        AND session_id IN (
          SELECT id FROM sessions
          WHERE status = 'ended'
             OR (archived_at IS NOT NULL AND archived_at < ${cutoffIso})
        )
    `.pipe(
      Effect.map((rows) => rows[0]?.count ?? 0),
      Effect.orElseSucceed(() => 0),
    )

    if (toPrune > 0) {
      yield* sql`
        UPDATE messages
        SET raw_json = NULL
        WHERE raw_json IS NOT NULL
          AND session_id IN (
            SELECT id FROM sessions
            WHERE status = 'ended'
               OR (archived_at IS NOT NULL AND archived_at < ${cutoffIso})
          )
      `.pipe(Effect.ignore)
    }

    // 2. Shrink legacy oversized raw_json blobs on remaining threads to minimal fork anchors.
    const oversized = yield* sql<{ readonly id: string; readonly raw_json: string }>`
      SELECT id, raw_json
      FROM messages
      WHERE raw_json IS NOT NULL AND length(raw_json) > ${RAW_COMPACT_THRESHOLD_BYTES}
      LIMIT ${maxCompactRows}
    `.pipe(Effect.orElseSucceed(() => []))

    if (oversized.length > 0) {
      yield* Effect.gen(function* () {
        for (const row of oversized) {
          let parsed: unknown
          try {
            parsed = JSON.parse(row.raw_json)
          } catch {
            parsed = undefined
          }
          const compacted = parsed === undefined ? undefined : compactRawAnchor(parsed)
          const next = compacted === undefined ? null : JSON.stringify(compacted)
          yield* sql`UPDATE messages SET raw_json = ${next} WHERE id = ${row.id}`
        }
      }).pipe(sql.withTransaction, Effect.ignore)
    }

    // 3. Reclaim free pages & checkpoint WAL.
    const autoVacuum = yield* pragmaNumber(sql, sql`PRAGMA auto_vacuum`)
    const freelist = yield* pragmaNumber(sql, sql`PRAGMA freelist_count`)
    const pageCount = yield* pragmaNumber(sql, sql`PRAGMA page_count`)

    let vacuumed: CompactionStats["vacuumed"] = "none"
    if (autoVacuum === 2 && freelist > 0) {
      yield* sql`PRAGMA incremental_vacuum(${INCREMENTAL_VACUUM_PAGES})`.pipe(Effect.ignore)
      vacuumed = "incremental"
    } else if (
      autoVacuum === 0 &&
      freelist >= ONE_TIME_VACUUM_MIN_FREELIST &&
      pageCount <= ONE_TIME_VACUUM_MAX_PAGES
    ) {
      yield* sql`PRAGMA auto_vacuum = INCREMENTAL`.pipe(
        Effect.andThen(sql`VACUUM`),
        Effect.tap(() => Effect.sync(() => (vacuumed = "full"))),
        Effect.ignore,
      )
    }

    yield* sql`PRAGMA wal_checkpoint(PASSIVE)`.pipe(Effect.ignore)
    yield* sql`PRAGMA optimize`.pipe(Effect.ignore)

    return {
      prunedEndedAndArchived: toPrune,
      compactedRawRows: oversized.length,
      vacuumed,
    } satisfies CompactionStats
  })

export const DatabaseMaintenance = {
  background: Layer.effectDiscard(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const runOnce = compactDatabase(sql).pipe(
        Effect.tap((stats) =>
          stats.prunedEndedAndArchived > 0 ||
          stats.compactedRawRows > 0 ||
          stats.vacuumed !== "none"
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
