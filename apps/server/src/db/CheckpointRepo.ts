import type { TurnChanges } from "@humanity/contracts"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"

export const CheckpointKind = Schema.Literals(["turn", "before_rewind"])
export type CheckpointKind = typeof CheckpointKind.Type

export interface Checkpoint {
  readonly id: string
  readonly sessionId: string
  readonly messageId: string
  readonly kind: CheckpointKind
  readonly commit: string
  readonly folder: string
  readonly head: string | null
  readonly createdAt: string
}

const CheckpointRow = Schema.Struct({
  id: Schema.String,
  session_id: Schema.String,
  message_id: Schema.String,
  kind: CheckpointKind,
  commit_sha: Schema.String,
  folder: Schema.String,
  head: Schema.optional(Schema.NullOr(Schema.String)),
  created_at: Schema.String,
})

const toCheckpoint = (row: typeof CheckpointRow.Type): Checkpoint => ({
  id: row.id,
  sessionId: row.session_id,
  messageId: row.message_id,
  kind: row.kind,
  commit: row.commit_sha,
  folder: row.folder,
  head: row.head ?? null,
  createdAt: row.created_at,
})

export interface TurnChangesRecord extends TurnChanges {
  readonly sessionId: string
  readonly startCommit: string
  readonly endCommit: string
  readonly folder: string
  readonly createdAt: string
}

const TurnChangesRow = Schema.Struct({
  message_id: Schema.String,
  session_id: Schema.String,
  start_commit: Schema.String,
  end_commit: Schema.String,
  folder: Schema.String,
  files: Schema.Number,
  additions: Schema.Number,
  deletions: Schema.Number,
  tests_changed: Schema.Number,
  created_at: Schema.String,
})

const totalsIn = (row: typeof TurnChangesRow.Type): TurnChanges => ({
  messageId: row.message_id,
  files: row.files,
  additions: row.additions,
  deletions: row.deletions,
  ...(row.tests_changed === 0 ? {} : { testsChanged: true }),
})

const toTurnChanges = (row: typeof TurnChangesRow.Type): TurnChangesRecord => ({
  ...totalsIn(row),
  sessionId: row.session_id,
  startCommit: row.start_commit,
  endCommit: row.end_commit,
  folder: row.folder,
  createdAt: row.created_at,
})

export class CheckpointRepo extends Context.Service<
  CheckpointRepo,
  {
    readonly insert: (checkpoint: Checkpoint) => Effect.Effect<void>
    readonly find: (
      sessionId: string,
      messageId: string,
      kind: CheckpointKind,
    ) => Effect.Effect<Option.Option<Checkpoint>>
    readonly latest: (sessionId: string) => Effect.Effect<Option.Option<Checkpoint>>
    readonly earliest: (sessionId: string) => Effect.Effect<Option.Option<Checkpoint>>
    readonly listTurns: (sessionId: string) => Effect.Effect<ReadonlyArray<Checkpoint>>
    readonly recentTurns: (
      sessionId: string,
      folder: string,
      limit: number,
    ) => Effect.Effect<ReadonlyArray<TurnChangesRecord>>
    readonly listTurnRecords: (sessionId: string) => Effect.Effect<ReadonlyArray<TurnChangesRecord>>
    readonly removeForMessages: (
      sessionId: string,
      messageIds: ReadonlyArray<string>,
    ) => Effect.Effect<void>
    readonly insertTurnChanges: (record: TurnChangesRecord) => Effect.Effect<void>
    readonly turnChanges: (
      sessionId: string,
      messageId: string,
    ) => Effect.Effect<Option.Option<TurnChangesRecord>>
    readonly listTurnChanges: (sessionId: string) => Effect.Effect<ReadonlyArray<TurnChanges>>
    readonly lastTurnChanges: (sessionId: string) => Effect.Effect<Option.Option<TurnChangesRecord>>
  }
>()("humanity/CheckpointRepo") {
  static readonly layer = Layer.effect(
    CheckpointRepo,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const findOne = SqlSchema.findOneOption({
        Request: Schema.Struct({
          sessionId: Schema.String,
          messageId: Schema.String,
          kind: Schema.String,
        }),
        Result: CheckpointRow,
        execute: ({ sessionId, messageId, kind }) =>
          sql`SELECT * FROM checkpoints WHERE session_id = ${sessionId} AND message_id = ${messageId} AND kind = ${kind} ORDER BY rowid DESC LIMIT 1`,
      })
      const findLatest = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: CheckpointRow,
        execute: (sessionId) =>
          sql`SELECT * FROM checkpoints WHERE session_id = ${sessionId} ORDER BY rowid DESC LIMIT 1`,
      })

      const findEarliest = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: CheckpointRow,
        execute: (sessionId) =>
          sql`SELECT * FROM checkpoints WHERE session_id = ${sessionId} ORDER BY rowid ASC LIMIT 1`,
      })

      const findTurns = SqlSchema.findAll({
        Request: Schema.String,
        Result: CheckpointRow,
        execute: (sessionId) =>
          sql`SELECT * FROM checkpoints WHERE session_id = ${sessionId} AND kind = 'turn' ORDER BY rowid`,
      })

      const recentTurns = SqlSchema.findAll({
        Request: Schema.Struct({
          sessionId: Schema.String,
          folder: Schema.String,
          limit: Schema.Int,
        }),
        Result: TurnChangesRow,
        execute: ({ sessionId, folder, limit }) =>
          sql`SELECT * FROM turn_changes WHERE session_id=${sessionId} AND folder=${folder} ORDER BY rowid DESC LIMIT ${limit}`,
      })
      const findTurnRecords = SqlSchema.findAll({
        Request: Schema.String,
        Result: TurnChangesRow,
        execute: (sessionId) =>
          sql`SELECT * FROM turn_changes WHERE session_id = ${sessionId} ORDER BY rowid`,
      })

      const insert = (checkpoint: Checkpoint) =>
        sql`
          INSERT INTO checkpoints ${sql.insert({
            id: checkpoint.id,
            session_id: checkpoint.sessionId,
            message_id: checkpoint.messageId,
            kind: checkpoint.kind,
            commit_sha: checkpoint.commit,
            folder: checkpoint.folder,
            head: checkpoint.head,
            created_at: checkpoint.createdAt,
          })}
        `.pipe(Effect.asVoid, Effect.orDie)

      const find = (sessionId: string, messageId: string, kind: CheckpointKind) =>
        findOne({ sessionId, messageId, kind }).pipe(
          Effect.map(Option.map(toCheckpoint)),
          Effect.orDie,
        )

      const latest = (sessionId: string) =>
        findLatest(sessionId).pipe(Effect.map(Option.map(toCheckpoint)), Effect.orDie)

      const earliest = (sessionId: string) =>
        findEarliest(sessionId).pipe(Effect.map(Option.map(toCheckpoint)), Effect.orDie)

      const removeForMessages = (sessionId: string, messageIds: ReadonlyArray<string>) =>
        messageIds.length === 0
          ? Effect.void
          : Effect.forEach(
              Array.from({ length: Math.ceil(messageIds.length / 500) }, (_, index) =>
                messageIds.slice(index * 500, (index + 1) * 500),
              ),
              (chunk) =>
                Effect.andThen(
                  sql`DELETE FROM checkpoints WHERE session_id = ${sessionId} AND ${sql.in("message_id", chunk)}`,
                  sql`DELETE FROM turn_changes WHERE session_id = ${sessionId} AND ${sql.in("message_id", chunk)}`,
                ),
              { discard: true },
            ).pipe(Effect.orDie)

      const insertTurnChanges = (record: TurnChangesRecord) =>
        sql`
          INSERT OR REPLACE INTO turn_changes ${sql.insert({
            message_id: record.messageId,
            session_id: record.sessionId,
            start_commit: record.startCommit,
            end_commit: record.endCommit,
            folder: record.folder,
            files: record.files,
            additions: record.additions,
            deletions: record.deletions,
            tests_changed: record.testsChanged === true ? 1 : 0,
            created_at: record.createdAt,
          })}
        `.pipe(Effect.asVoid, Effect.orDie)

      const findTurnChanges = SqlSchema.findOneOption({
        Request: Schema.Struct({ sessionId: Schema.String, messageId: Schema.String }),
        Result: TurnChangesRow,
        execute: ({ sessionId, messageId }) =>
          sql`SELECT * FROM turn_changes WHERE session_id = ${sessionId} AND message_id = ${messageId}`,
      })
      const findAllTurnChanges = SqlSchema.findAll({
        Request: Schema.String,
        Result: TurnChangesRow,
        execute: (sessionId) =>
          sql`SELECT * FROM turn_changes WHERE session_id = ${sessionId} ORDER BY rowid`,
      })

      const turnChanges = (sessionId: string, messageId: string) =>
        findTurnChanges({ sessionId, messageId }).pipe(
          Effect.map(Option.map(toTurnChanges)),
          Effect.orDie,
        )

      const listTurnChanges = (sessionId: string) =>
        findAllTurnChanges(sessionId).pipe(
          Effect.map((rows) => rows.map(totalsIn)),
          Effect.orDie,
        )

      const findLastTurnChanges = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: TurnChangesRow,
        execute: (sessionId) =>
          sql`SELECT * FROM turn_changes WHERE session_id = ${sessionId} ORDER BY rowid DESC LIMIT 1`,
      })
      const lastTurnChanges = (sessionId: string) =>
        findLastTurnChanges(sessionId).pipe(Effect.map(Option.map(toTurnChanges)), Effect.orDie)

      return CheckpointRepo.of({
        insert,
        find,
        latest,
        earliest,
        listTurns: (sessionId) =>
          findTurns(sessionId).pipe(
            Effect.map((rows) => rows.map(toCheckpoint)),
            Effect.orDie,
          ),
        recentTurns: (sessionId, folder, limit) =>
          recentTurns({ sessionId, folder, limit }).pipe(
            Effect.map((rows) => rows.map(toTurnChanges).reverse()),
            Effect.orDie,
          ),
        listTurnRecords: (sessionId) =>
          findTurnRecords(sessionId).pipe(
            Effect.map((rows) => rows.map(toTurnChanges)),
            Effect.orDie,
          ),
        removeForMessages,
        insertTurnChanges,
        turnChanges,
        listTurnChanges,
        lastTurnChanges,
      })
    }),
  )
}
