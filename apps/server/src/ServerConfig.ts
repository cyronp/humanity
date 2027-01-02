import { DEFAULT_DAEMON_PORT } from "@humanity/contracts"
import { Context, Effect, FileSystem, Layer } from "effect"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { applyPendingRestore } from "./services/backups.ts"

export interface ServerConfigShape {
  readonly home: string
  readonly host: "127.0.0.1"
  readonly port: number
  readonly databasePath: string
  readonly worktreesDir: string
  readonly reposDir: string
  readonly threadsDir: string
  readonly attachmentsDir: string
  readonly accountsDir: string
  readonly codexAccountsDir: string
  readonly kiroAccountsDir: string
  readonly antigravityAccountsDir: string
  readonly authTokenPath: string
  readonly githubTokenPath: string
  readonly gitlabTokenPath: string
  readonly gitlabHostPath: string
  readonly mcpConfigPath: string
  readonly mcpSignInsDir: string
  readonly outsideAppsPath: string
  readonly addedAgentsPath: string
  readonly agentSetupsPath: string
  readonly addedAgentsDir: string
  readonly pluginDir: string
  readonly pluginViewsDir: string
  readonly skillsOffPath: string
  readonly terminalsDir: string
  readonly checkpointsDir: string
  readonly shellIntegrationDir: string
  readonly envDir: string
  readonly backupsDir: string
  readonly screenshotsDir: string
  readonly secretsDir: string
  /** Pictures of the visual checks Humanity had. They go with their thread. */
  readonly capturesDir: string
  readonly speechDir: string
  readonly webDist: string | undefined
  readonly webOrigin: string
}

const make = (options: {
  readonly home: string
  readonly port: number
  readonly webDist?: string | undefined
  readonly webOrigin?: string | undefined
}): ServerConfigShape => {
  const home = resolve(options.home)
  return {
    home,
    host: "127.0.0.1",
    port: options.port,
    databasePath: join(home, "humanity.db"),
    worktreesDir: join(home, "worktrees"),
    reposDir: join(home, "repos"),
    threadsDir: join(home, "threads"),
    attachmentsDir: join(home, "attachments"),
    accountsDir: join(home, "accounts"),
    codexAccountsDir: join(home, "codex-accounts"),
    kiroAccountsDir: join(home, "kiro-accounts"),
    antigravityAccountsDir: join(home, "antigravity-accounts"),
    authTokenPath: join(home, "auth-token"),
    githubTokenPath: join(home, "github-token"),
    gitlabTokenPath: join(home, "gitlab-token"),
    gitlabHostPath: join(home, "gitlab-host"),
    mcpConfigPath: join(home, "mcp.json"),
    mcpSignInsDir: join(home, "mcp-sign-ins"),
    outsideAppsPath: join(home, "outside-apps.json"),
    addedAgentsPath: join(home, "agents.json"),
    agentSetupsPath: join(home, "agent-setups.json"),
    addedAgentsDir: join(home, "agents"),
    pluginDir: join(home, "plugin"),
    pluginViewsDir: join(home, "plugin-views"),
    skillsOffPath: join(home, "skills-off.json"),
    terminalsDir: join(home, "terminals"),
    checkpointsDir: join(home, "checkpoints"),
    shellIntegrationDir: join(home, "shell-integration"),
    envDir: join(home, "env"),
    backupsDir: join(home, "backups"),
    screenshotsDir: join(home, "screenshots"),
    secretsDir: join(home, "secrets"),
    capturesDir: join(home, "captures"),
    speechDir: join(home, "speech"),
    webDist: options.webDist,
    webOrigin: options.webOrigin ?? `http://127.0.0.1:${options.port}`,
  }
}

export class ServerConfig extends Context.Service<ServerConfig, ServerConfigShape>()(
  "humanity/ServerConfig",
) {
  static readonly layer = (options: Parameters<typeof make>[0]) =>
    Layer.effect(
      ServerConfig,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const config = make(options)
        yield* fs.makeDirectory(config.worktreesDir, { recursive: true })
        yield* fs.makeDirectory(config.reposDir, { recursive: true })
        yield* fs.makeDirectory(config.threadsDir, { recursive: true })
        yield* fs.makeDirectory(config.attachmentsDir, { recursive: true })
        yield* fs.makeDirectory(config.accountsDir, { recursive: true })
        yield* fs.makeDirectory(config.codexAccountsDir, { recursive: true })
        yield* fs.makeDirectory(config.kiroAccountsDir, { recursive: true })
        yield* fs.makeDirectory(config.antigravityAccountsDir, { recursive: true })
        yield* Effect.try(() => applyPendingRestore(config)).pipe(
          Effect.tap((restored) =>
            restored === undefined
              ? Effect.void
              : Effect.logInfo(`Restored the backup ${restored}`),
          ),
          Effect.catch((error) =>
            Effect.logError("Could not restore the backup", String(error.cause ?? error)),
          ),
        )
        return config
      }).pipe(Effect.orDie),
    )

  static readonly fromEnv = (options: {
    readonly webDist?: string | undefined
    readonly webOrigin?: string | undefined
  }) => {
    const port = Number(process.env["HUMANITY_PORT"] ?? DEFAULT_DAEMON_PORT)
    return ServerConfig.layer({
      home: process.env["HUMANITY_HOME"] ?? join(homedir(), ".humanity"),
      port: Number.isInteger(port) && port > 0 ? port : DEFAULT_DAEMON_PORT,
      ...options,
    })
  }
}
