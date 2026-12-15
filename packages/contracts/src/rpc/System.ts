import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { BackupState, RecordingsUsage, SystemFolder, SystemInfo } from "../domain/System.ts"
import { ProjectId } from "../domain/Project.ts"
import { SessionId } from "../domain/Session.ts"
import { BackupFailed, FolderOpenFailed, ProjectNotFound, SessionNotFound } from "../Errors.ts"

export const SystemRpcs = RpcGroup.make(
  Rpc.make("System.info", {
    success: SystemInfo,
  }),
  Rpc.make("System.openFolder", {
    payload: { folder: SystemFolder },
    error: FolderOpenFailed,
  }),
  Rpc.make("System.openWorkFolder", {
    payload: {
      sessionId: Schema.NullOr(SessionId),
      projectId: Schema.NullOr(ProjectId),
      folder: Schema.optional(Schema.String),
    },
    error: Schema.Union([FolderOpenFailed, SessionNotFound, ProjectNotFound]),
  }),
  Rpc.make("System.recordings", {
    success: RecordingsUsage,
  }),
  Rpc.make("System.clearRecordings", {
    success: RecordingsUsage,
  }),
  Rpc.make("System.backups", {
    success: BackupState,
  }),
  Rpc.make("System.backUp", {
    success: BackupState,
    error: BackupFailed,
  }),
  Rpc.make("System.restoreBackup", {
    payload: { name: Schema.NullOr(Schema.String) },
    success: BackupState,
    error: BackupFailed,
  }),
  Rpc.make("System.deleteBackup", {
    payload: { name: Schema.String },
    success: BackupState,
    error: BackupFailed,
  }),
)
