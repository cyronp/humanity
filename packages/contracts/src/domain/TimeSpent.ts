import { Schema } from "effect"
import { SessionId, type SessionStatus } from "./Session.ts"

export const TimeSpent = Schema.Struct({
  workingMs: Schema.Number,
  waitingMs: Schema.Number,
  idleMs: Schema.Number,
})
export type TimeSpent = typeof TimeSpent.Type

export const NO_TIME_SPENT: TimeSpent = { workingMs: 0, waitingMs: 0, idleMs: 0 }

export type TimeKind = "working" | "waiting" | "idle"

export const timeKindOf = (status: SessionStatus): TimeKind | undefined => {
  switch (status) {
    case "running":
      return "working"
    case "waiting_for_human":
      return "waiting"
    case "idle":
    case "interrupted":
    case "error":
      return "idle"
    case "ended":
      return undefined
  }
}

export const ThreadTimeSpent = Schema.Struct({
  sessionId: SessionId,
  time: TimeSpent,
})
export type ThreadTimeSpent = typeof ThreadTimeSpent.Type

export const MAX_NOTES_LENGTH = 100_000

export const SessionNotes = Schema.Struct({
  text: Schema.String,
  updatedAt: Schema.NullOr(Schema.String),
})
export type SessionNotes = typeof SessionNotes.Type

export const formatSpan = (ms: number): string => {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 1) return ms < 1_000 ? "0s" : `${Math.round(ms / 1_000)}s`
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`
  const days = Math.floor(hours / 24)
  return hours % 24 === 0 ? `${days}d` : `${days}d ${hours % 24}h`
}
