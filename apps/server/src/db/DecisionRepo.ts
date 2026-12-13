import {
  ApprovalDecision,
  Autonomy,
  DecisionMaker,
  type DecisionQuery,
  type DecisionRecord,
  ProjectId,
  SessionId,
} from "@humanity/contracts"
import { Context, Effect, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"

export interface NewDecision {
  readonly id: string
  readonly sessionId: string
  readonly projectId: string
  readonly toolUseId: string
  readonly toolName: string
  readonly summary: string
  readonly decision: ApprovalDecision
  readonly decidedBy: DecisionMaker
  readonly autonomy: Autonomy
  readonly sensitivePath: string | null
  readonly message: string | null
  readonly createdAt: string
}

const DecisionRow = Schema.Struct({
  id: Schema.String,
  session_id: SessionId,
  project_id: ProjectId,
  thread_title: Schema.NullOr(Schema.String),
  project_name: Schema.NullOr(Schema.String),
  tool_name: Schema.String,
  summary: Schema.String,
  decision: ApprovalDecision,
  decided_by: DecisionMaker,
  autonomy: Autonomy,
  sensitive_path: Schema.NullOr(Schema.String),
  message: Schema.NullOr(Schema.String),
  created_at: Schema.String,
})

const toRecord = (row: typeof DecisionRow.Type): DecisionRecord => ({
  id: row.id,
  sessionId: row.session_id,
  projectId: row.project_id,
  threadTitle: row.thread_title,
  projectName: row.project_name,
  toolName: row.tool_name,
  summary: row.summary,
  decision: row.decision,
  decidedBy: row.decided_by,
  autonomy: row.autonomy,
  sensitivePath: row.sensitive_path,
  message: row.message,
  createdAt: row.created_at,
})

export const DEFAULT_DECISIONS_PAGE = 200

export class DecisionRepo extends Context.Service<
  DecisionRepo,
  {
    readonly record: (decision: NewDecision) => Effect.Effect<void>
    readonly list: (query: DecisionQuery) => Effect.Effect<ReadonlyArray<DecisionRecord>>
  }
>()("humanity/DecisionRepo") {
  static readonly layer = Layer.effect(
    DecisionRepo,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const record = (decision: NewDecision) =>
        sql`
          INSERT INTO decisions ${sql.insert({
            id: decision.id,
            session_id: decision.sessionId,
            project_id: decision.projectId,
            tool_use_id: decision.toolUseId,
            tool_name: decision.toolName,
            summary: decision.summary,
            decision: decision.decision,
            decided_by: decision.decidedBy,
            autonomy: decision.autonomy,
            sensitive_path: decision.sensitivePath,
            message: decision.message,
            created_at: decision.createdAt,
          })}
        `.pipe(
          Effect.asVoid,
          Effect.catch((error) =>
            Effect.logWarning("could not record a decision", { error: String(error) }),
          ),
        )

      const findPage = SqlSchema.findAll({
        Request: Schema.Struct({
          projectId: Schema.NullOr(Schema.String),
          sessionId: Schema.NullOr(Schema.String),
          before: Schema.NullOr(Schema.String),
          limit: Schema.Number,
        }),
        Result: DecisionRow,
        execute: (request) => {
          const conditions = [
            ...(request.projectId === null ? [] : [sql`d.project_id = ${request.projectId}`]),
            ...(request.sessionId === null ? [] : [sql`d.session_id = ${request.sessionId}`]),
            ...(request.before === null ? [] : [sql`d.created_at < ${request.before}`]),
          ]
          return sql`
            SELECT d.id, d.session_id, d.project_id, s.title AS thread_title,
              p.name AS project_name, d.tool_name, d.summary, d.decision, d.decided_by,
              d.autonomy, d.sensitive_path, d.message, d.created_at
            FROM decisions d
            LEFT JOIN sessions s ON s.id = d.session_id
            LEFT JOIN projects p ON p.id = d.project_id
            ${conditions.length === 0 ? sql`` : sql`WHERE ${sql.and(conditions)}`}
            ORDER BY d.created_at DESC, d.rowid DESC
            LIMIT ${request.limit}
          `
        },
      })

      const list = (query: DecisionQuery) =>
        findPage({
          projectId: query.projectId ?? null,
          sessionId: query.sessionId ?? null,
          before: query.before ?? null,
          limit: query.limit ?? DEFAULT_DECISIONS_PAGE,
        }).pipe(
          Effect.map((rows) => rows.map(toRecord)),
          Effect.orDie,
        )

      return DecisionRepo.of({ record, list })
    }),
  )
}
