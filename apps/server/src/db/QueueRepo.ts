import {
  goalGoesOn,
  ThreadGoal,
  DeliveryStatus,
  AttachmentUpload,
  type QueuedMessage,
} from "@humanity/contracts"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"

export interface QueuedRecord {
  readonly id: string
  readonly sessionId: string
  readonly text: string
  readonly uploads: ReadonlyArray<AttachmentUpload>
  readonly mentions: ReadonlyArray<string>
  readonly createdAt: string
  readonly sendAt?: string | null
  readonly after?: ReadonlyArray<string>
  readonly position?: number
}

const QueuedRow = Schema.Struct({
  id: Schema.String,
  session_id: Schema.String,
  text: Schema.String,
  uploads_json: Schema.String,
  mentions_json: Schema.String,
  created_at: Schema.String,
  send_at: Schema.NullOr(Schema.String),
  after_json: Schema.NullOr(Schema.String),
  position: Schema.Number,
})

const Uploads = Schema.fromJsonString(Schema.Array(AttachmentUpload))
const Mentions = Schema.fromJsonString(Schema.Array(Schema.String))
const decodeUploads = Schema.decodeUnknownOption(Uploads)
const decodeMentions = Schema.decodeUnknownOption(Mentions)

const toRecord = (row: typeof QueuedRow.Type): QueuedRecord => ({
  id: row.id,
  sessionId: row.session_id,
  text: row.text,
  uploads: Option.getOrElse(decodeUploads(row.uploads_json), () => []),
  mentions: Option.getOrElse(decodeMentions(row.mentions_json), () => []),
  createdAt: row.created_at,
  sendAt: row.send_at,
  after: row.after_json === null ? [] : Option.getOrElse(decodeMentions(row.after_json), () => []),
  position: row.position,
})

export const isHeld = (record: QueuedRecord): boolean => (record.after ?? []).length > 0

export const queuedView = (record: QueuedRecord): QueuedMessage => ({
  id: record.id,
  text: record.text,
  attachments: record.uploads.map((upload) => upload.name),
  createdAt: record.createdAt,
  ...(record.sendAt == null ? {} : { sendAt: record.sendAt }),
  ...(isHeld(record) ? { after: record.after } : {}),
})

export class QueueRepo extends Context.Service<
  QueueRepo,
  {
    readonly goals: Effect.Effect<Map<string, ThreadGoal>>
    readonly updateGoal: (id: string, goal: ThreadGoal | null) => Effect.Effect<void>
    readonly submitOnce: <E>(
      sessionId: string,
      id: string,
      send: Effect.Effect<DeliveryStatus, E>,
    ) => Effect.Effect<DeliveryStatus, E>
    readonly add: (record: QueuedRecord) => Effect.Effect<void>
    readonly list: (sessionId: string) => Effect.Effect<ReadonlyArray<QueuedRecord>>
    readonly take: (sessionId: string, id: string) => Effect.Effect<Option.Option<QueuedRecord>>
    readonly edit: (
      sessionId: string,
      id: string,
      original: string,
      text: string,
    ) => Effect.Effect<boolean>
    readonly reorder: (sessionId: string, ids: ReadonlyArray<string>) => Effect.Effect<void>
    readonly scheduled: Effect.Effect<ReadonlyArray<QueuedRecord>>
    readonly held: Effect.Effect<ReadonlyArray<QueuedRecord>>
    readonly release: (id: string) => Effect.Effect<void>
  }
>()("humanity/QueueRepo") {
  static readonly layer = Layer.effect(
    QueueRepo,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const findAll = SqlSchema.findAll({
        Request: Schema.String,
        Result: QueuedRow,
        execute: (sessionId) =>
          sql`SELECT * FROM queued_messages WHERE session_id = ${sessionId} ORDER BY position, rowid`,
      })
      const findOne = SqlSchema.findOneOption({
        Request: Schema.Struct({ sessionId: Schema.String, id: Schema.String }),
        Result: QueuedRow,
        execute: ({ sessionId, id }) =>
          sql`SELECT * FROM queued_messages WHERE session_id = ${sessionId} AND id = ${id}`,
      })

      const lastPosition = SqlSchema.findOne({
        Request: Schema.String,
        Result: Schema.Struct({ last: Schema.Number }),
        execute: (sessionId) =>
          sql`SELECT COALESCE(MAX(position), 0) AS last FROM queued_messages WHERE session_id = ${sessionId}`,
      })
      const findScheduled = SqlSchema.findAll({
        Request: Schema.Void,
        Result: QueuedRow,
        execute: () =>
          sql`SELECT * FROM queued_messages WHERE send_at IS NOT NULL ORDER BY send_at, position`,
      })

      const findHeld = SqlSchema.findAll({
        Request: Schema.Void,
        Result: QueuedRow,
        execute: () =>
          sql`SELECT * FROM queued_messages WHERE after_json IS NOT NULL ORDER BY rowid`,
      })

      const add = (record: QueuedRecord) =>
        Effect.gen(function* () {
          const position = record.position ?? (yield* lastPosition(record.sessionId)).last + 1
          yield* sql`
            INSERT INTO queued_messages ${sql.insert({
              id: record.id,
              session_id: record.sessionId,
              text: record.text,
              uploads_json: JSON.stringify(record.uploads),
              mentions_json: JSON.stringify(record.mentions),
              created_at: record.createdAt,
              send_at: record.sendAt ?? null,
              after_json: isHeld(record) ? JSON.stringify(record.after) : null,
              position,
            })}
          `
        }).pipe(sql.withTransaction, Effect.orDie)

      const list = (sessionId: string) =>
        findAll(sessionId).pipe(
          Effect.map((rows) => rows.map(toRecord)),
          Effect.orDie,
        )

      const take = (sessionId: string, id: string) =>
        Effect.gen(function* () {
          const found = yield* findOne({ sessionId, id })
          if (Option.isNone(found)) return Option.none<QueuedRecord>()
          yield* sql`DELETE FROM queued_messages WHERE session_id = ${sessionId} AND id = ${id}`
          return Option.some(toRecord(found.value))
        }).pipe(sql.withTransaction, Effect.orDie)

      const reorder = (sessionId: string, ids: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const waiting = (yield* findAll(sessionId)).map((row) => row.id)
          const wanted = [...new Set(ids)].filter((id) => waiting.includes(id))
          const order = [...wanted, ...waiting.filter((id) => !wanted.includes(id))]
          yield* Effect.forEach(
            order,
            (id, index) =>
              sql`UPDATE queued_messages SET position = ${index + 1} WHERE session_id = ${sessionId} AND id = ${id}`,
            { discard: true },
          )
        }).pipe(sql.withTransaction, Effect.orDie)

      const scheduled = findScheduled(undefined).pipe(
        Effect.map((rows) => rows.map(toRecord)),
        Effect.orDie,
      )

      const held = findHeld(undefined).pipe(
        Effect.map((rows) => rows.map(toRecord)),
        Effect.orDie,
      )

      const release = (id: string) =>
        sql`UPDATE queued_messages SET send_at = NULL, after_json = NULL WHERE id = ${id}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        )

      const submitOnce = <E>(
        sessionId: string,
        id: string,
        send: Effect.Effect<DeliveryStatus, E>,
      ) =>
        Effect.gen(function* () {
          const claim =
            yield* sql`INSERT OR IGNORE INTO message_receipts (session_id, command_id, status)
            VALUES (${sessionId}, ${id}, 'uncertain') RETURNING command_id`.pipe(Effect.orDie)
          if (!claim.length) {
            const rows =
              yield* sql`SELECT status FROM message_receipts WHERE session_id = ${sessionId} AND command_id = ${id}`.pipe(
                Effect.orDie,
              )
            return Schema.decodeUnknownSync(DeliveryStatus)(rows[0]?.status ?? "uncertain")
          }
          const status = yield* send.pipe(
            Effect.tapError(() =>
              sql`DELETE FROM message_receipts WHERE session_id = ${sessionId} AND command_id = ${id}`.pipe(
                Effect.orDie,
              ),
            ),
          )
          yield* sql`UPDATE message_receipts SET status = ${status} WHERE session_id = ${sessionId} AND command_id = ${id}`.pipe(
            Effect.orDie,
          )
          return status
        })

      const goals = Effect.gen(function* () {
        const rows = yield* sql<{ session_id: string; goal: string }>`SELECT * FROM thread_goals`
        const map = new Map<string, ThreadGoal>()
        for (const row of rows) {
          const found = Schema.decodeUnknownOption(Schema.fromJsonString(ThreadGoal))(row.goal)
          if (Option.isSome(found))
            map.set(
              row.session_id,
              goalGoesOn(found.value.status) ? { ...found.value, status: "paused" } : found.value,
            )
        }
        return map
      }).pipe(Effect.orDie)
      const updateGoal = (id: string, goal: ThreadGoal | null) =>
        (goal === null
          ? sql`DELETE FROM thread_goals WHERE session_id = ${id}`
          : sql`INSERT OR REPLACE INTO thread_goals (session_id, goal) VALUES (${id}, ${JSON.stringify(goal)})`
        ).pipe(Effect.orDie, Effect.asVoid)
      const edit = (sessionId: string, id: string, original: string, text: string) =>
        sql`UPDATE queued_messages SET text=${text} WHERE session_id=${sessionId} AND id=${id} AND text=${original} RETURNING id`.pipe(
          Effect.map((rows) => rows.length === 1),
          Effect.orDie,
        )
      return QueueRepo.of({
        edit,
        goals,
        updateGoal,
        submitOnce,
        add,
        list,
        take,
        reorder,
        scheduled,
        held,
        release,
      })
    }),
  )
}
