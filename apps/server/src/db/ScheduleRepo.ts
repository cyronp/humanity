import {
  AgentProvider,
  Autonomy,
  ProjectId,
  ReasoningEffort,
  type ScheduledTask,
  ScheduleRepeat,
  SessionId,
} from "@humanity/contracts"
import { Context, Effect, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"

const ScheduleRow = Schema.Struct({
  id: Schema.String,
  project_id: ProjectId,
  title: Schema.String,
  prompt: Schema.String,
  provider: AgentProvider,
  model: Schema.NullOr(Schema.String),
  effort: Schema.NullOr(ReasoningEffort),
  autonomy: Autonomy,
  worktree: Schema.Int,
  preset_id: Schema.NullOr(Schema.String),
  repeat: Schema.NullOr(ScheduleRepeat),
  next_run_at: Schema.NullOr(Schema.String),
  last_run_at: Schema.NullOr(Schema.String),
  last_session_id: Schema.NullOr(SessionId),
  bind_to_session_id: Schema.NullOr(SessionId),
  problem: Schema.NullOr(Schema.String),
  created_at: Schema.String,
})

const toTask = (row: typeof ScheduleRow.Type): ScheduledTask => ({
  id: row.id,
  projectId: row.project_id,
  title: row.title,
  prompt: row.prompt,
  provider: row.provider,
  model: row.model,
  effort: row.effort,
  autonomy: row.autonomy,
  worktree: row.worktree === 1,
  ...(row.preset_id === null ? {} : { presetId: row.preset_id }),
  repeat: row.repeat,
  nextRunAt: row.next_run_at,
  lastRunAt: row.last_run_at,
  lastSessionId: row.last_session_id,
  ...(row.bind_to_session_id === null ? {} : { bindToSessionId: row.bind_to_session_id }),
  problem: row.problem,
  createdAt: row.created_at,
})

export type ScheduleOutcome = Pick<ScheduledTask, "nextRunAt" | "lastRunAt"> &
  Partial<Pick<ScheduledTask, "lastSessionId" | "problem">>

export class ScheduleRepo extends Context.Service<
  ScheduleRepo,
  {
    readonly add: (task: ScheduledTask) => Effect.Effect<void>
    readonly list: Effect.Effect<ReadonlyArray<ScheduledTask>>
    readonly due: (now: string) => Effect.Effect<ReadonlyArray<ScheduledTask>>
    readonly update: (id: string, outcome: ScheduleOutcome) => Effect.Effect<void>
    readonly remove: (id: string) => Effect.Effect<void>
  }
>()("humanity/ScheduleRepo") {
  static readonly layer = Layer.effect(
    ScheduleRepo,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const findAll = SqlSchema.findAll({
        Request: Schema.Void,
        Result: ScheduleRow,
        execute: () =>
          sql`SELECT * FROM scheduled_tasks ORDER BY next_run_at IS NULL, next_run_at, created_at`,
      })
      const findDue = SqlSchema.findAll({
        Request: Schema.String,
        Result: ScheduleRow,
        execute: (now) =>
          sql`SELECT * FROM scheduled_tasks WHERE next_run_at <= ${now} ORDER BY next_run_at`,
      })

      return ScheduleRepo.of({
        add: (task) =>
          sql`
            INSERT INTO scheduled_tasks ${sql.insert({
              id: task.id,
              project_id: task.projectId,
              title: task.title,
              prompt: task.prompt,
              provider: task.provider,
              model: task.model,
              effort: task.effort,
              autonomy: task.autonomy,
              worktree: task.worktree ? 1 : 0,
              preset_id: task.presetId ?? null,
              repeat: task.repeat,
              next_run_at: task.nextRunAt,
              last_run_at: task.lastRunAt,
              last_session_id: task.lastSessionId,
              bind_to_session_id: task.bindToSessionId ?? null,
              problem: task.problem,
              created_at: task.createdAt,
            })}
          `.pipe(Effect.asVoid, Effect.orDie),
        list: findAll().pipe(
          Effect.map((rows) => rows.map(toTask)),
          Effect.orDie,
        ),
        due: (now) =>
          findDue(now).pipe(
            Effect.map((rows) => rows.map(toTask)),
            Effect.orDie,
          ),
        update: (id, outcome) =>
          sql`
            UPDATE scheduled_tasks SET ${sql.update({
              next_run_at: outcome.nextRunAt,
              last_run_at: outcome.lastRunAt,
              ...(outcome.lastSessionId === undefined
                ? {}
                : { last_session_id: outcome.lastSessionId }),
              ...(outcome.problem === undefined ? {} : { problem: outcome.problem }),
            })} WHERE id = ${id}
          `.pipe(Effect.asVoid, Effect.orDie),
        remove: (id) =>
          sql`DELETE FROM scheduled_tasks WHERE id = ${id}`.pipe(Effect.asVoid, Effect.orDie),
      })
    }),
  )
}
