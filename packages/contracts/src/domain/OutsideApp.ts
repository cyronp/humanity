import { Schema } from "effect"

/** An app outside Humanity that the human lets open threads. Its key is shown once and never kept. */
export const OutsideApp = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  createdAt: Schema.String,
  lastUsedAt: Schema.NullOr(Schema.String),
})
export type OutsideApp = typeof OutsideApp.Type

export const MAX_OUTSIDE_APP_NAME = 60

export const AddedOutsideApp = Schema.Struct({
  app: OutsideApp,
  url: Schema.String,
  key: Schema.String,
})
export type AddedOutsideApp = typeof AddedOutsideApp.Type
