import { Schema } from "effect"

export const RunningTaskKind = Schema.Literals(["agent", "command", "other"])
export type RunningTaskKind = typeof RunningTaskKind.Type

export const RunningTask = Schema.Struct({
  id: Schema.String,
  toolUseId: Schema.NullOr(Schema.String),
  kind: RunningTaskKind,
  title: Schema.String,
  agentType: Schema.NullOr(Schema.String),
  background: Schema.Boolean,
  activity: Schema.NullOr(Schema.String),
  startedAt: Schema.String,
})
export type RunningTask = typeof RunningTask.Type
