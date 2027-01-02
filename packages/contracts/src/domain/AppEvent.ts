import { Schema } from "effect"
import { ThemeChange } from "./Theme.ts"

export const AppPart = Schema.Literals([
  "projects",
  "extensions",
  "preferences",
  "schedules",
  "presets",
])
export type AppPart = typeof AppPart.Type

export const AppEvent = Schema.Union([
  Schema.TaggedStruct("Changed", { part: AppPart }),
  Schema.TaggedStruct("ThemeSet", { change: ThemeChange }),
])
export type AppEvent = typeof AppEvent.Type
