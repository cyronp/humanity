import { Effect } from "effect"
import { isRecord } from "../unknown.ts"

const MAX_DEPTH = 4
const MAX_KEYS = 40

/** The names and kinds in a value, never what it says: the log holds nothing of the thread. */
export const shapeOf = (value: unknown, depth = 0): unknown => {
  if (value === null) return "null"
  if (Array.isArray(value)) {
    return depth >= MAX_DEPTH || value.length === 0 ? "array" : [shapeOf(value[0], depth + 1)]
  }
  if (!isRecord(value)) return typeof value
  if (depth >= MAX_DEPTH) return "object"
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, MAX_KEYS)
      .map(([key, each]) => [/^\w{1,40}$/.test(key) ? key : "…", shapeOf(each, depth + 1)]),
  )
}

export type LogUnreadable = (what: string, raw: unknown) => Effect.Effect<void>

/** Says once per kind that an agent sent something Humanity does not understand. */
export const makeLogUnreadable = (from: string): LogUnreadable => {
  const told = new Set<string>()
  return (what, raw) =>
    Effect.suspend(() => {
      if (told.has(what)) return Effect.void
      told.add(what)
      return Effect.logWarning("the agent sent something Humanity cannot read", {
        from,
        what,
        shape: JSON.stringify(shapeOf(raw)),
      })
    })
}
