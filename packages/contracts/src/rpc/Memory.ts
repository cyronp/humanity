import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  ArchitectureDecision,
  ArchitectureDecisionDraft,
  Memory,
  MemoryChange,
  MemoryDelivery,
  MemoryDraft,
  MemoryExportPreview,
  MemoryList,
  MemorySelection,
} from "../domain/Memory.ts"
import { ProjectId } from "../domain/Project.ts"
import { AgentProvider } from "../domain/Provider.ts"
import { SessionId } from "../domain/Session.ts"
import { MemoryUnavailable, ProjectNotFound, SessionNotFound } from "../Errors.ts"

export const MemoryRpcs = RpcGroup.make(
  Rpc.make("Memory.list", {
    payload: { projectId: Schema.NullOr(ProjectId) },
    success: MemoryList,
  }),
  Rpc.make("Memory.save", {
    payload: { memory: MemoryDraft, supersedes: Schema.optional(Schema.String) },
    success: Memory,
    error: Schema.Union([MemoryUnavailable, ProjectNotFound]),
  }),
  Rpc.make("Memory.change", {
    payload: { id: Schema.String, change: MemoryChange },
    success: Memory,
    error: MemoryUnavailable,
  }),
  Rpc.make("Memory.remove", { payload: { id: Schema.String } }),
  Rpc.make("Memory.selection", {
    payload: {
      projectId: ProjectId,
      provider: AgentProvider,
      sessionId: Schema.optional(SessionId),
      excluded: Schema.optional(Schema.Array(Schema.String)),
    },
    success: MemorySelection,
  }),
  Rpc.make("Memory.exclude", {
    payload: { sessionId: SessionId, memoryId: Schema.String, excluded: Schema.Boolean },
    error: SessionNotFound,
  }),
  Rpc.make("Memory.deliveries", {
    payload: { sessionId: SessionId },
    success: Schema.Array(MemoryDelivery),
  }),
  Rpc.make("Memory.exportPreview", {
    payload: { projectId: ProjectId, path: Schema.NonEmptyString },
    success: MemoryExportPreview,
    error: Schema.Union([MemoryUnavailable, ProjectNotFound]),
  }),
  Rpc.make("Memory.export", {
    payload: {
      projectId: ProjectId,
      path: Schema.NonEmptyString,
      /** What the preview showed, so nothing newer is overwritten. */
      before: Schema.String,
      after: Schema.String,
    },
    error: Schema.Union([MemoryUnavailable, ProjectNotFound]),
  }),
  Rpc.make("Memory.import", {
    payload: { projectId: ProjectId, path: Schema.NonEmptyString },
    success: Schema.Struct({ added: Schema.Int, skipped: Schema.Int }),
    error: Schema.Union([MemoryUnavailable, ProjectNotFound]),
  }),
  Rpc.make("Memory.decisions", {
    payload: { projectId: Schema.NullOr(ProjectId) },
    success: Schema.Array(ArchitectureDecision),
  }),
  Rpc.make("Memory.saveDecision", {
    payload: { decision: ArchitectureDecisionDraft },
    success: ArchitectureDecision,
    error: Schema.Union([MemoryUnavailable, ProjectNotFound]),
  }),
  Rpc.make("Memory.removeDecision", { payload: { id: Schema.String } }),
)
