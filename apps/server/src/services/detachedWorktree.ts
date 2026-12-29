import { CHECKS_TIMEOUT_MS, effectiveSettingsOf, type Project } from "@humanity/contracts"
import { Effect, FileSystem } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { randomUUID } from "node:crypto"
import { mkdir, readdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import { isInsideDir } from "../paths.ts"
import { runProcess } from "../process.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { GitService } from "./GitService.ts"
import { projectEnvironmentVariables } from "./projectEnvironment.ts"
import { setupCommand } from "./sessionHelpers.ts"
import { copyIgnoredFiles, removeOnceFree } from "./worktreeLifecycle.ts"

/** Worktrees Humanity makes for itself in one folder of the project, and removes when done. */
export const makeDetachedWorktrees = (folder: string) =>
  Effect.gen(function* () {
    const git = yield* GitService
    const fs = yield* FileSystem.FileSystem
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const config = yield* ServerConfig

    const drop = (project: Project, path: string) =>
      git.worktreeRemove(project.localPath, path).pipe(
        Effect.catch(() => removeOnceFree(fs, path)),
        Effect.ignore,
      )

    const setUp = (project: Project, path: string) =>
      Effect.gen(function* () {
        const settings = effectiveSettingsOf(project)
        yield* copyIgnoredFiles(project.localPath, path, settings.copyIgnoredFiles)
        const setup = setupCommand(settings.setupScript)
        if (setup === undefined) return
        const env = yield* projectEnvironmentVariables(fs, config, project.id)
        const ran = yield* runProcess(
          spawner,
          ChildProcess.make(setup, [], {
            cwd: path,
            shell: true,
            extendEnv: true,
            env: { ...env },
          }),
        ).pipe(
          Effect.timeoutOption(CHECKS_TIMEOUT_MS),
          Effect.mapError((error) => `The worktree's setup failed: ${String(error)}`),
        )
        if (ran._tag === "None") return yield* Effect.fail("The worktree's setup timed out.")
        if (ran.value.exitCode !== 0) {
          return yield* Effect.fail(
            `The worktree's setup failed with exit code ${ran.value.exitCode}.`,
          )
        }
      })

    /** `prepare` puts the files in place before the project's setup script runs on them. */
    const use = <A, E, B>(
      project: Project,
      commit: string,
      prepare: (path: string) => Effect.Effect<B, string>,
      fn: (path: string) => Effect.Effect<A, E>,
    ): Effect.Effect<A, E | string> =>
      Effect.suspend(() => {
        const path = join(config.worktreesDir, project.id, folder, randomUUID().slice(0, 8))
        return Effect.gen(function* () {
          yield* Effect.tryPromise(() => mkdir(dirname(path), { recursive: true })).pipe(
            Effect.mapError((cause) => `Could not prepare the folder: ${String(cause)}`),
          )
          yield* git
            .exec(project.localPath, ["worktree", "add", "--quiet", "--detach", "--", path, commit])
            .pipe(Effect.mapError((error) => `Could not create a worktree: ${error.message}`))
          yield* prepare(path)
          yield* setUp(project, path)
          return yield* fn(path)
        }).pipe(Effect.ensuring(drop(project, path)))
      })

    /** What a daemon that stopped halfway left behind. */
    const clean = (project: Project) =>
      Effect.gen(function* () {
        const root = join(config.worktreesDir, project.id, folder)
        const entries = yield* Effect.tryPromise(() => readdir(root, { withFileTypes: true })).pipe(
          Effect.orElseSucceed(() => []),
        )
        for (const entry of entries) {
          const path = join(root, entry.name)
          if (entry.isDirectory() && isInsideDir(root, path)) yield* drop(project, path)
        }
      })

    return { use, clean }
  })

/** Removes what the project's history has and the restored files do not. */
export const removeUnlisted = (
  git: GitService["Service"],
  fs: FileSystem.FileSystem,
  target: string,
  listed: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const list = (args: ReadonlyArray<string>) =>
      Effect.map(git.exec(target, ["ls-files", "-z", ...args]), (out) =>
        out.split("\0").filter((path) => path !== ""),
      )
    const ignored = new Set(yield* list(["--cached", "--ignored", "--exclude-standard"]))
    const kept = new Set(listed)
    for (const path of yield* list([])) {
      if (kept.has(path) || ignored.has(path)) continue
      const absolute = join(target, path)
      if (!isInsideDir(target, absolute)) continue
      yield* fs.remove(absolute, { force: true }).pipe(Effect.ignore)
    }
  })
