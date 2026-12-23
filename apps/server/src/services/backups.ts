import {
  BACKUP_NAME_PATTERN,
  BackupFailed,
  type BackupInfo,
  type BackupState,
  MAX_BACKUPS_KEPT,
} from "@humanity/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { basename, join } from "node:path"
import type { ServerConfigShape } from "../ServerConfig.ts"

const DATABASE = "humanity.db"
const KEPT_FILES = ["mcp.json", "gitlab-host"] as const
const KEPT_FOLDERS = ["env"] as const
const PENDING = "restore-pending"
const MIGRATIONS_TABLE = "effect_sql_migrations"

const stamp = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

const freshName = (config: ServerConfigShape, date: Date) => {
  const base = stamp(date)
  let name = base
  for (let index = 2; existsSync(join(config.backupsDir, name)); index++) name = `${base}-${index}`
  return name
}

const pendingPath = (config: ServerConfigShape) => join(config.home, PENDING)

const copyKept = (from: string, to: string) => {
  for (const file of KEPT_FILES) {
    if (existsSync(join(from, file))) cpSync(join(from, file), join(to, file))
  }
  for (const folder of KEPT_FOLDERS) {
    if (existsSync(join(from, folder)))
      cpSync(join(from, folder), join(to, folder), { recursive: true })
  }
}

const listBackups = (config: ServerConfigShape): ReadonlyArray<BackupInfo> => {
  if (!existsSync(config.backupsDir)) return []
  return readdirSync(config.backupsDir)
    .filter((name) => BACKUP_NAME_PATTERN.test(name))
    .flatMap((name) => {
      const database = join(config.backupsDir, name, DATABASE)
      if (!existsSync(database)) return []
      const info = statSync(database)
      return [{ name, createdAt: info.mtime.toISOString(), bytes: info.size }]
    })
    .toSorted((a, b) => b.name.localeCompare(a.name))
}

const pendingName = (config: ServerConfigShape): string | null => {
  const path = pendingPath(config)
  if (!existsSync(path)) return null
  const name = readFileSync(path, "utf8").trim()
  return BACKUP_NAME_PATTERN.test(name) ? name : null
}

const stateOf = (config: ServerConfigShape): BackupState => ({
  backups: listBackups(config),
  pendingRestore: pendingName(config),
})

const prune = (config: ServerConfigShape) => {
  const pending = pendingName(config)
  for (const old of listBackups(config).slice(MAX_BACKUPS_KEPT)) {
    if (old.name !== pending)
      rmSync(join(config.backupsDir, old.name), { recursive: true, force: true })
  }
}

const failure = (cause: unknown) =>
  new BackupFailed({ reason: cause instanceof Error ? cause.message : String(cause) })

export const backupState = (config: ServerConfigShape): Effect.Effect<BackupState> =>
  Effect.sync(() => stateOf(config))

export const backUp = (
  config: ServerConfigShape,
): Effect.Effect<BackupState, BackupFailed, SqlClient.SqlClient> =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const name = freshName(config, new Date())
    const folder = join(config.backupsDir, name)
    yield* Effect.try({ try: () => mkdirSync(folder, { recursive: true }), catch: failure })
    yield* sql`VACUUM INTO ${join(folder, DATABASE)}`.pipe(
      Effect.mapError(failure),
      Effect.tapError(() => Effect.sync(() => rmSync(folder, { recursive: true, force: true }))),
    )
    return yield* Effect.try({
      try: () => {
        copyKept(config.home, folder)
        prune(config)
        return stateOf(config)
      },
      catch: failure,
    })
  })

const copyDatabase = (from: string, to: string) => {
  const source = new DatabaseSync(from)
  try {
    source.prepare("VACUUM INTO ?").run(to)
  } finally {
    source.close()
  }
}

const appliedMigration = (path: string): number => {
  const database = new DatabaseSync(path)
  try {
    const row = database.prepare(`SELECT MAX(migration_id) AS id FROM ${MIGRATIONS_TABLE}`).get()
    return Number(row?.["id"] ?? 0)
  } catch {
    return 0
  } finally {
    database.close()
  }
}

export const backUpBeforeMigrating = (
  config: ServerConfigShape,
  latestMigration: number,
): string | undefined => {
  if (!existsSync(config.databasePath)) return undefined
  if (appliedMigration(config.databasePath) >= latestMigration) return undefined
  const name = freshName(config, new Date())
  const folder = join(config.backupsDir, name)
  mkdirSync(folder, { recursive: true })
  try {
    copyDatabase(config.databasePath, join(folder, DATABASE))
    copyKept(config.home, folder)
  } catch (cause) {
    rmSync(folder, { recursive: true, force: true })
    throw cause
  }
  prune(config)
  return name
}

export const setPendingRestore = (
  config: ServerConfigShape,
  name: string | null,
): Effect.Effect<BackupState, BackupFailed> =>
  Effect.try({
    try: () => {
      if (name === null) {
        rmSync(pendingPath(config), { force: true })
        return stateOf(config)
      }
      if (!listBackups(config).some((backup) => backup.name === name)) {
        throw new Error(`There is no backup named ${name}.`)
      }
      writeFileSync(pendingPath(config), name, { mode: 0o600 })
      return stateOf(config)
    },
    catch: failure,
  })

export const deleteBackup = (
  config: ServerConfigShape,
  name: string,
): Effect.Effect<BackupState, BackupFailed> =>
  Effect.try({
    try: () => {
      if (!BACKUP_NAME_PATTERN.test(name)) throw new Error(`There is no backup named ${name}.`)
      if (pendingName(config) === name) rmSync(pendingPath(config), { force: true })
      rmSync(join(config.backupsDir, name), { recursive: true, force: true })
      return stateOf(config)
    },
    catch: failure,
  })

export const applyPendingRestore = (config: ServerConfigShape): string | undefined => {
  const name = pendingName(config)
  rmSync(pendingPath(config), { force: true })
  if (name === null) return undefined
  const source = join(config.backupsDir, name)
  if (!existsSync(join(source, DATABASE))) return undefined
  const incoming = `${config.databasePath}.restoring`
  rmSync(incoming, { force: true })
  cpSync(join(source, DATABASE), incoming)
  const before = join(config.backupsDir, freshName(config, new Date()))
  mkdirSync(before, { recursive: true })
  if (existsSync(config.databasePath)) copyDatabase(config.databasePath, join(before, DATABASE))
  copyKept(config.home, before)
  for (const suffix of ["-wal", "-shm"]) rmSync(`${config.databasePath}${suffix}`, { force: true })
  renameSync(incoming, config.databasePath)
  for (const file of KEPT_FILES) {
    rmSync(join(config.home, file), { force: true })
    if (existsSync(join(source, file))) cpSync(join(source, file), join(config.home, file))
  }
  for (const folder of KEPT_FOLDERS) {
    rmSync(join(config.home, folder), { recursive: true, force: true })
    if (existsSync(join(source, folder))) {
      cpSync(join(source, folder), join(config.home, folder), { recursive: true })
    }
  }
  return basename(source)
}
