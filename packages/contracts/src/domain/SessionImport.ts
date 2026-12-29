import { Schema } from "effect"
import { HandoffEntryKind } from "./Handoff.ts"
import { AgentProvider } from "./Provider.ts"
import { SessionId } from "./Session.ts"

export const ImportCandidate = Schema.Struct({
  id: Schema.String,
  provider: AgentProvider,
  accountId: Schema.String,
  accountName: Schema.String,
  conversationId: Schema.String,
  folder: Schema.String,
  title: Schema.String,
  updatedAt: Schema.String,
  /** Native goes on in the same conversation. Handoff starts another one from a record of it. */
  resume: Schema.Literals(["native", "handoff"]),
  resumeNote: Schema.NullOr(Schema.String),
  imported: Schema.NullOr(SessionId),
})
export type ImportCandidate = typeof ImportCandidate.Type

export const ImportListing = Schema.Struct({
  candidates: Schema.Array(ImportCandidate),
  /** What could not be read, by provider and account. */
  problems: Schema.Array(Schema.String),
})
export type ImportListing = typeof ImportListing.Type

export const ImportPreview = Schema.Struct({
  candidate: ImportCandidate,
  messages: Schema.Int,
  toolCalls: Schema.Int,
  /** Lines of the file that are not entries. They are left out. */
  skipped: Schema.Int,
  entries: Schema.Array(Schema.Struct({ kind: HandoffEntryKind, text: Schema.String })),
  handoff: Schema.String,
})
export type ImportPreview = typeof ImportPreview.Type
