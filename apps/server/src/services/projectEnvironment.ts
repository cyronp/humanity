import {
  EnvironmentInvalid,
  envNameProblem,
  formatDotenv,
  parseDotenv,
  type ProjectEnvironment,
} from "@humanity/contracts"
import { Effect, type FileSystem } from "effect"
import { join } from "node:path"
import type { ServerConfigShape } from "../ServerConfig.ts"

const fileOf = (config: ServerConfigShape, projectId: string) =>
  join(config.envDir, `${projectId.replace(/[^A-Za-z0-9_-]/g, "_")}.env`)

export const readProjectEnvironment = (
  fs: FileSystem.FileSystem,
  config: ServerConfigShape,
  projectId: string,
): Effect.Effect<ProjectEnvironment, EnvironmentInvalid> =>
  Effect.gen(function* () {
    const path = fileOf(config, projectId)
    if (!(yield* fs.exists(path).pipe(Effect.orElseSucceed(() => false)))) return { variables: [] }
    const text = yield* fs
      .readFileString(path)
      .pipe(
        Effect.mapError(
          (error) => new EnvironmentInvalid({ reason: `Could not read ${path}: ${error.message}` }),
        ),
      )
    return {
      variables: parseDotenv(text).filter((each) => envNameProblem(each.name) === undefined),
    }
  })

export const projectEnvironmentVariables = (
  fs: FileSystem.FileSystem,
  config: ServerConfigShape,
  projectId: string,
): Effect.Effect<Record<string, string>> =>
  readProjectEnvironment(fs, config, projectId).pipe(
    Effect.map((environment) =>
      Object.fromEntries(environment.variables.map((each) => [each.name, each.value])),
    ),
    Effect.catch((error) =>
      Effect.as(Effect.logWarning("could not read a project's environment", error.reason), {}),
    ),
  )

export const writeProjectEnvironment = (
  fs: FileSystem.FileSystem,
  config: ServerConfigShape,
  projectId: string,
  environment: ProjectEnvironment,
): Effect.Effect<ProjectEnvironment, EnvironmentInvalid> =>
  Effect.gen(function* () {
    const seen = new Set<string>()
    const variables = environment.variables.map((each) => ({ ...each, name: each.name.trim() }))
    for (const variable of variables) {
      const problem = envNameProblem(variable.name)
      if (problem !== undefined) return yield* new EnvironmentInvalid({ reason: problem })
      if (seen.has(variable.name)) {
        return yield* new EnvironmentInvalid({ reason: `${variable.name} is set twice.` })
      }
      seen.add(variable.name)
    }
    const path = fileOf(config, projectId)
    const failed = (error: { readonly message: string }) =>
      new EnvironmentInvalid({ reason: `Could not write ${path}: ${error.message}` })
    if (variables.length === 0) {
      yield* fs.remove(path, { force: true }).pipe(Effect.mapError(failed))
      return { variables: [] }
    }
    yield* fs
      .makeDirectory(config.envDir, { recursive: true, mode: 0o700 })
      .pipe(Effect.mapError(failed))
    const temporary = `${path}.${process.pid}.tmp`
    yield* fs
      .writeFileString(temporary, formatDotenv(variables), { mode: 0o600 })
      .pipe(Effect.mapError(failed))
    yield* fs.rename(temporary, path).pipe(Effect.mapError(failed))
    return { variables }
  })

export const removeProjectEnvironment = (
  fs: FileSystem.FileSystem,
  config: ServerConfigShape,
  projectId: string,
): Effect.Effect<void> => fs.remove(fileOf(config, projectId), { force: true }).pipe(Effect.ignore)
