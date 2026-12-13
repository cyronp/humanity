import { SystemRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { ServerConfig } from "../ServerConfig.ts"
import { backUp, backupState, deleteBackup, setPendingRestore } from "../services/backups.ts"
import { SystemService } from "../services/SystemService.ts"

export const SystemHandlers = SystemRpcs.toLayer(
  Effect.gen(function* () {
    const system = yield* SystemService
    const config = yield* ServerConfig
    const sql = yield* SqlClient.SqlClient
    return SystemRpcs.of({
      "System.info": () => system.info,
      "System.openFolder": ({ folder }) => system.openFolder(folder),
      "System.recordings": () => system.recordings,
      "System.clearRecordings": () => system.clearRecordings,
      "System.backups": () => backupState(config),
      "System.backUp": () => backUp(config).pipe(Effect.provideService(SqlClient.SqlClient, sql)),
      "System.restoreBackup": ({ name }) => setPendingRestore(config, name),
      "System.deleteBackup": ({ name }) => deleteBackup(config, name),
    })
  }),
)
