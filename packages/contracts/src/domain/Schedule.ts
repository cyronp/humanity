import { Schema } from "effect"
import { Autonomy } from "./Policy.ts"
import { ProjectId } from "./Project.ts"
import { AgentProvider } from "./Provider.ts"
import { ReasoningEffort, SessionId } from "./Session.ts"

export const ScheduleRepeat = Schema.Literals(["hour", "day", "weekday", "week"])
export type ScheduleRepeat = typeof ScheduleRepeat.Type

export const REPEAT_WORDS: Readonly<Record<ScheduleRepeat, string>> = {
  hour: "Every hour",
  day: "Every day",
  weekday: "Every weekday",
  week: "Every week",
}

export const MAX_SCHEDULED_TASKS = 50

export const ScheduledTask = Schema.Struct({
  id: Schema.String,
  projectId: ProjectId,
  title: Schema.String,
  prompt: Schema.String,
  provider: AgentProvider,
  model: Schema.NullOr(Schema.String),
  effort: Schema.NullOr(ReasoningEffort),
  autonomy: Autonomy,
  worktree: Schema.Boolean,
  /** Left out, each run takes the project's default. */
  presetId: Schema.optional(Schema.NullOr(Schema.String)),
  repeat: Schema.NullOr(ScheduleRepeat),
  nextRunAt: Schema.NullOr(Schema.String),
  lastRunAt: Schema.NullOr(Schema.String),
  lastSessionId: Schema.NullOr(SessionId),
  bindToSessionId: Schema.optional(Schema.NullOr(SessionId)),
  problem: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
})
export type ScheduledTask = typeof ScheduledTask.Type

const step = (from: Date, repeat: ScheduleRepeat): Date => {
  const next = new Date(from)
  if (repeat === "hour") {
    next.setTime(next.getTime() + 3_600_000)
    return next
  }
  next.setDate(next.getDate() + (repeat === "week" ? 7 : 1))
  while (repeat === "weekday" && (next.getDay() === 0 || next.getDay() === 6)) {
    next.setDate(next.getDate() + 1)
  }
  return next
}

export const nextRunAfter = (last: string, repeat: ScheduleRepeat, now: Date): string => {
  let next = step(new Date(last), repeat)
  if (repeat === "hour" && next <= now) {
    const hours = Math.floor((now.getTime() - next.getTime()) / 3_600_000) + 1
    next = new Date(next.getTime() + hours * 3_600_000)
  }
  while (next <= now) next = step(next, repeat)
  return next.toISOString()
}
