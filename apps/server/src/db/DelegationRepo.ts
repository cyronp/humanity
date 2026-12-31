import { Effect, Option, Schema } from "effect"
import { SqlClient } from "effect/sql"

export const Place = Schema.Union([
  Schema.TaggedStruct("worktree", {
    base: Schema.NullOr(Schema.String),
    fromOrigin: Schema.Boolean,
  }),
  Schema.TaggedStruct("beside", { threadId: Schema.String }),
])
export type Place = typeof Place.Type

export interface Delegation {
  readonly childId: string
  readonly parentId: string
  readonly notify: boolean
  readonly owed: boolean
  readonly place: Place | null
}

interface Row {
  readonly child_id: string
  readonly parent_id: string
  readonly notify: number
  readonly owed: number
  readonly place_json: string | null
}

const decodePlace = Schema.decodeUnknownOption(Schema.fromJsonString(Place))

const toDelegation = (row: Row): Delegation => ({
  childId: row.child_id,
  parentId: row.parent_id,
  notify: row.notify !== 0,
  owed: row.owed !== 0,
  place: row.place_json === null ? null : Option.getOrNull(decodePlace(row.place_json)),
})

export const makeDelegationRepo = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient

  const add = (delegation: Delegation) =>
    sql`INSERT INTO delegations ${sql.insert({
      child_id: delegation.childId,
      parent_id: delegation.parentId,
      notify: delegation.notify ? 1 : 0,
      owed: delegation.owed ? 1 : 0,
      place_json: delegation.place === null ? null : JSON.stringify(delegation.place),
    })}`.pipe(Effect.asVoid, Effect.orDie)

  const get = (childId: string) =>
    sql<Row>`SELECT * FROM delegations WHERE child_id = ${childId}`.pipe(
      Effect.map(([row]) => (row === undefined ? undefined : toDelegation(row))),
      Effect.orDie,
    )

  const owedTo = (parentId: string) =>
    sql<Row>`SELECT * FROM delegations WHERE parent_id = ${parentId} AND owed = 1 ORDER BY rowid`.pipe(
      Effect.map((rows) => rows.map(toDelegation)),
      Effect.orDie,
    )

  const setOwed = (childId: string, owed: boolean) =>
    sql`UPDATE delegations SET owed = ${owed ? 1 : 0} WHERE child_id = ${childId}`.pipe(
      Effect.asVoid,
      Effect.orDie,
    )

  const clearPlace = (childId: string) =>
    sql`UPDATE delegations SET place_json = NULL WHERE child_id = ${childId}`.pipe(
      Effect.asVoid,
      Effect.orDie,
    )

  return { add, get, owedTo, setOwed, clearPlace }
})

export type DelegationRepo = Effect.Success<typeof makeDelegationRepo>
