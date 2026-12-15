import { FolderOpenFailed, SystemRpcs } from "@humanity/contracts"
import { existingFolder } from "../files/fileOps.ts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { ServerConfig } from "../ServerConfig.ts"
import { backUp, backupState, deleteBackup, setPendingRestore } from "../services/backups.ts"
import { ProjectService } from "../services/ProjectService.ts"
import { SessionService } from "../services/SessionService.ts"
import { SystemService } from "../services/SystemService.ts"

export const SystemHandlers = SystemRpcs.toLayer(
  Effect.gen(function* () {
    const system = yield* SystemService
    const config = yield* ServerConfig
    const sql = yield* SqlClient.SqlClient
    const sessions = yield* SessionService
    const projects = yield* ProjectService
    return SystemRpcs.of({
      "System.info": () => system.info,
      "System.openFolder": ({ folder }) => system.openFolder(folder),
      "System.openWorkFolder": ({ sessionId, projectId, folder: inside }) =>
        Effect.gen(function* () {
          const root =
            sessionId !== null
              ? (yield* sessions.get(sessionId)).worktreePath
              : projectId !== null
                ? (yield* projects.get(projectId)).localPath
                : undefined
          if (root === undefined) return
          const folder =
            inside === undefined || inside === ""
              ? root
              : yield* existingFolder(root, inside).pipe(
                  Effect.mapError(
                    (error) => new FolderOpenFailed({ path: inside, reason: error.message }),
                  ),
                )
          yield* system.openPath(folder)
        }),
      "System.recordings": () => system.recordings,
      "System.clearRecordings": () => system.clearRecordings,
      "System.backups": () => backupState(config),
      "System.backUp": () => backUp(config).pipe(Effect.provideService(SqlClient.SqlClient, sql)),
      "System.restoreBackup": ({ name }) => setPendingRestore(config, name),
      "System.deleteBackup": ({ name }) => deleteBackup(config, name),
    })
  }),
)
