import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { AppEvent } from "../domain/AppEvent.ts"
import { ScheduledTask } from "../domain/Schedule.ts"

export const AppRpcs = RpcGroup.make(
  Rpc.make("App.events", { success: AppEvent, stream: true }),
  Rpc.make("App.schedules", { success: Schema.Array(ScheduledTask) }),
  Rpc.make("App.removeSchedule", { payload: { id: Schema.String } }),
)
