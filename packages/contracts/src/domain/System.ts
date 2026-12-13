import { Schema } from "effect"

export const SystemInfo = Schema.Struct({
  dataDir: Schema.String,
  recordingsDir: Schema.String,
  port: Schema.Number,
  platform: Schema.String,
  arch: Schema.String,
  osRelease: Schema.String,
  nodeVersion: Schema.String,
  electronVersion: Schema.NullOr(Schema.String),
})
export type SystemInfo = typeof SystemInfo.Type

export const SystemFolder = Schema.Literals(["data", "recordings"])
export type SystemFolder = typeof SystemFolder.Type

export const RecordingsUsage = Schema.Struct({
  files: Schema.Number,
  bytes: Schema.Number,
})
export type RecordingsUsage = typeof RecordingsUsage.Type

export const BACKUP_NAME_PATTERN = /^\d{8}-\d{6}(?:-\d+)?$/

export const MAX_BACKUPS_KEPT = 10

export const BackupInfo = Schema.Struct({
  name: Schema.String,
  createdAt: Schema.String,
  bytes: Schema.Number,
})
export type BackupInfo = typeof BackupInfo.Type

export const BackupState = Schema.Struct({
  backups: Schema.Array(BackupInfo),
  pendingRestore: Schema.NullOr(Schema.String),
})
export type BackupState = typeof BackupState.Type
