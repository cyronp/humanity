import { AgentComment } from "@humanity/contracts"
import { Context, Effect, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"

const CommentRow = Schema.Struct({
  id: Schema.String,
  provider: AgentComment.fields.provider,
  scope: AgentComment.fields.scope,
  path: Schema.String,
  side: AgentComment.fields.side,
  line: Schema.Int,
  line_text: Schema.String,
  body: Schema.String,
  created_at: Schema.String,
})

const toComment = ({ line_text, created_at, ...row }: typeof CommentRow.Type): AgentComment => ({
  ...row,
  lineText: line_text,
  createdAt: created_at,
})

export class AgentCommentRepo extends Context.Service<
  AgentCommentRepo,
  {
    readonly list: (sessionId: string) => Effect.Effect<ReadonlyArray<AgentComment>>
    readonly add: (sessionId: string, comments: ReadonlyArray<AgentComment>) => Effect.Effect<void>
    readonly remove: (sessionId: string, ids: ReadonlyArray<string>) => Effect.Effect<void>
  }
>()("humanity/AgentCommentRepo") {
  static readonly layer = Layer.effect(
    AgentCommentRepo,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const findAll = SqlSchema.findAll({
        Request: Schema.String,
        Result: CommentRow,
        execute: (sessionId) =>
          sql`SELECT * FROM agent_comments WHERE session_id = ${sessionId} ORDER BY rowid`,
      })

      const list = (sessionId: string) =>
        findAll(sessionId).pipe(
          Effect.map((rows) => rows.map(toComment)),
          Effect.orDie,
        )

      const add = (sessionId: string, comments: ReadonlyArray<AgentComment>) =>
        Effect.forEach(
          comments,
          ({ lineText, createdAt, ...comment }) =>
            sql`
              INSERT INTO agent_comments ${sql.insert({
                session_id: sessionId,
                ...comment,
                line_text: lineText,
                created_at: createdAt,
              })}
            `,
          { discard: true },
        ).pipe(sql.withTransaction, Effect.orDie)

      const remove = (sessionId: string, ids: ReadonlyArray<string>) =>
        ids.length === 0
          ? Effect.void
          : sql`
              DELETE FROM agent_comments
              WHERE session_id = ${sessionId} AND ${sql.in("id", ids)}
            `.pipe(Effect.asVoid, Effect.orDie)

      return AgentCommentRepo.of({ list, add, remove })
    }),
  )
}
