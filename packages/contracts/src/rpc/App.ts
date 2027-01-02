import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { AppEvent } from "../domain/AppEvent.ts"
import { AddedOutsideApp, OutsideApp } from "../domain/OutsideApp.ts"
import { ScheduledTask } from "../domain/Schedule.ts"
import { ExtensionInvalid } from "../Errors.ts"

export const AppRpcs = RpcGroup.make(
  Rpc.make("App.events", { success: AppEvent, stream: true }),
  Rpc.make("App.schedules", { success: Schema.Array(ScheduledTask) }),
  Rpc.make("App.removeSchedule", { payload: { id: Schema.String } }),
  Rpc.make("App.outsideApps", { success: Schema.Array(OutsideApp) }),
  Rpc.make("App.addOutsideApp", {
    payload: { name: Schema.String },
    success: AddedOutsideApp,
    error: ExtensionInvalid,
  }),
  Rpc.make("App.removeOutsideApp", { payload: { id: Schema.String } }),
)
