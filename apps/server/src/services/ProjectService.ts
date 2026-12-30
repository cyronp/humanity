import {
  Autonomy,
  type CloneEvent,
  CloneTargetExists,
  DEFAULT_PROJECT_SETTINGS,
  type DiscoveredChecks,
  type EnvironmentInvalid,
  type FolderEntry,
  GITLAB_DEFAULT_HOST,
  isNoProject,
  NO_PROJECT,
  PathNotFound,
  type Project,
  ProjectAlreadyExists,
  type ProjectIcon,
  ProjectId,
  type ProjectEnvironment,
  ProjectNotFound,
  ProjectSettings,
  type RecentFolder,
  MAX_REPO_CONFIG_BYTES,
  mergeRepoConfig,
  parseRepoConfig,
  type PermissionRule,
  type RepoConfig,
  REPO_CONFIG_FILE,
  RepoConfigChanged,
  type RepoConfigState,
  sameRule,
  StoredProjectSettings,
} from "@humanity/contracts"
import { createHash } from "node:crypto"
import { lstat, readFile } from "node:fs/promises"
import {
  readProjectEnvironment,
  removeProjectEnvironment,
  writeProjectEnvironment,
} from "./projectEnvironment.ts"
import { Context, DateTime, Effect, FileSystem, Layer, Option, Schema, Stream } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { randomUUID } from "node:crypto"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"
import type { UsedFolder } from "../claude/ClaudeHistory.ts"
import { expandHome, isInsideDir, shortenHome } from "../paths.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { type GitHubError, GitHubService } from "./GitHubService.ts"
import { type GitLabError, GitLabService } from "./GitLabService.ts"
import { credentialEnv } from "./gitCredentials.ts"
import { type GitError, GitService, parseGitHubFullName, parseGitLabRemote } from "./GitService.ts"
import { iconCandidates, iconMimeType, MAX_ICON_BYTES, WORKSPACE_ROOTS } from "./projectIcon.ts"
import { discoverProjectChecks } from "../checks/discover.ts"

const ProjectRow = Schema.Struct({
  id: ProjectId,
  name: Schema.String,
  local_path: Schema.String,
  github_full_name: Schema.NullOr(Schema.String),
  gitlab_host: Schema.NullOr(Schema.String),
  gitlab_full_path: Schema.NullOr(Schema.String),
  default_branch: Schema.String,
  default_autonomy: Schema.NullOr(Autonomy),
  settings_json: Schema.NullOr(Schema.String),
  created_at: Schema.String,
})

const SettingsJson = Schema.fromJsonString(StoredProjectSettings)
const decodeSettings = Schema.decodeUnknownOption(SettingsJson)
const encodeSettings = Schema.encodeSync(Schema.fromJsonString(ProjectSettings))

const readSettings = (json: string | null): ProjectSettings =>
  json === null
    ? DEFAULT_PROJECT_SETTINGS
    : decodeSettings(json).pipe(Option.getOrElse(() => DEFAULT_PROJECT_SETTINGS))

const toProject = (row: typeof ProjectRow.Type): Project => ({
  id: row.id,
  name: row.name,
  localPath: row.local_path,
  githubFullName: row.github_full_name,
  gitlab:
    row.gitlab_host === null || row.gitlab_full_path === null
      ? null
      : { host: row.gitlab_host, fullPath: row.gitlab_full_path },
  defaultBranch: row.default_branch,
  defaultAutonomy: row.default_autonomy,
  settings: readSettings(row.settings_json),
  createdAt: row.created_at,
})

interface RepoFile {
  readonly path: string
  readonly found: boolean
  readonly config: RepoConfig | undefined
  readonly error: string | null
  readonly hash: string | null
}

const repoFileCache = new Map<string, { readonly stamp: string; readonly file: RepoFile }>()

const readRepoFile = (localPath: string): Effect.Effect<RepoFile> =>
  Effect.tryPromise(async (): Promise<RepoFile> => {
    const path = join(localPath, REPO_CONFIG_FILE)
    const stat = await lstat(path).catch(() => undefined)
    if (stat === undefined)
      return { path, found: false, config: undefined, error: null, hash: null }
    const stamp = `${stat.mtimeMs}:${stat.size}`
    const cached = repoFileCache.get(path)
    if (cached?.stamp === stamp) return cached.file
    const file: RepoFile = !stat.isFile()
      ? { path, found: true, config: undefined, error: "It is not a plain file.", hash: null }
      : stat.size > MAX_REPO_CONFIG_BYTES
        ? { path, found: true, config: undefined, error: "It is larger than 64 KB.", hash: null }
        : await readFile(path, "utf8").then((text) => {
            const parsed = parseRepoConfig(text)
            const hash = createHash("sha256").update(text).digest("hex")
            return "config" in parsed
              ? { path, found: true, config: parsed.config, error: null, hash }
              : { path, found: true, config: undefined, error: parsed.error, hash }
          })
    repoFileCache.set(path, { stamp, file })
    return file
  }).pipe(
    Effect.orElseSucceed((): RepoFile => ({
      path: join(localPath, REPO_CONFIG_FILE),
      found: true,
      config: undefined,
      error: "It could not be read.",
      hash: null,
    })),
  )

const trustedFor = (settings: ProjectSettings, file: RepoFile) =>
  file.hash !== null && settings.trustedRepoConfig === file.hash

const withEffective = (project: Project): Effect.Effect<Project> =>
  isNoProject(project.id)
    ? Effect.succeed(project)
    : Effect.map(readRepoFile(project.localPath), (file) => ({
        ...project,
        effectiveSettings: mergeRepoConfig(
          project.settings,
          file.config,
          trustedFor(project.settings, file),
        ),
      }))

const MAX_FOLDERS = 50
const MAX_RECENT_FOLDERS = 12
const MAX_CANDIDATES = 500

const samePath = (a: string, b: string) =>
  process.platform === "linux" ? a === b : a.toLowerCase() === b.toLowerCase()

export class ProjectService extends Context.Service<
  ProjectService,
  {
    readonly list: Effect.Effect<ReadonlyArray<Project>>
    readonly get: (projectId: string) => Effect.Effect<Project, ProjectNotFound>
    readonly addLocal: (
      path: string,
    ) => Effect.Effect<Project, PathNotFound | GitError | ProjectAlreadyExists>
    readonly addableFolders: (
      used: ReadonlyArray<UsedFolder>,
    ) => Effect.Effect<ReadonlyArray<RecentFolder>>
    readonly listFolders: (
      folder: string,
      prefix: string,
    ) => Effect.Effect<ReadonlyArray<FolderEntry>>
    readonly setDefaultAutonomy: (
      projectId: string,
      autonomy: Autonomy | null,
    ) => Effect.Effect<Project, ProjectNotFound>
    readonly rename: (projectId: string, name: string) => Effect.Effect<Project, ProjectNotFound>
    readonly setSettings: (
      projectId: string,
      settings: ProjectSettings,
    ) => Effect.Effect<Project, ProjectNotFound>
    readonly discoverChecks: (projectId: string) => Effect.Effect<DiscoveredChecks, ProjectNotFound>
    readonly repoConfig: (projectId: string) => Effect.Effect<RepoConfigState, ProjectNotFound>
    readonly trustRepoConfig: (
      projectId: string,
      hash: string | null,
    ) => Effect.Effect<Project, ProjectNotFound | RepoConfigChanged>
    readonly addPermissionRule: (
      projectId: string,
      rule: PermissionRule,
    ) => Effect.Effect<Project, ProjectNotFound>
    readonly remove: (projectId: string) => Effect.Effect<void, ProjectNotFound>
    readonly environment: (
      projectId: string,
    ) => Effect.Effect<ProjectEnvironment, ProjectNotFound | EnvironmentInvalid>
    readonly setEnvironment: (
      projectId: string,
      environment: ProjectEnvironment,
    ) => Effect.Effect<ProjectEnvironment, ProjectNotFound | EnvironmentInvalid>
    readonly icon: (projectId: string) => Effect.Effect<ProjectIcon | null, ProjectNotFound>
    readonly cloneFromGitHub: (
      fullName: string,
    ) => Stream.Stream<
      CloneEvent,
      GitHubError | CloneTargetExists | ProjectAlreadyExists | PathNotFound | GitError
    >
    readonly cloneFromGitLab: (
      fullPath: string,
    ) => Stream.Stream<
      CloneEvent,
      GitLabError | CloneTargetExists | ProjectAlreadyExists | PathNotFound | GitError
    >
  }
>()("humanity/ProjectService") {
  static readonly layer = Layer.effect(
    ProjectService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const fs = yield* FileSystem.FileSystem
      const git = yield* GitService
      const config = yield* ServerConfig
      const github = yield* GitHubService
      const gitlab = yield* GitLabService

      const selectAll = SqlSchema.findAll({
        Request: Schema.Void,
        Result: ProjectRow,
        execute: () =>
          sql`SELECT * FROM projects WHERE id <> ${NO_PROJECT.id} ORDER BY created_at DESC`,
      })
      const selectById = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: ProjectRow,
        execute: (id) => sql`SELECT * FROM projects WHERE id = ${id}`,
      })

      yield* sql`
        INSERT INTO projects ${sql.insert({
          id: NO_PROJECT.id,
          name: NO_PROJECT.name,
          local_path: config.threadsDir,
          default_branch: NO_PROJECT.defaultBranch,
          created_at: DateTime.formatIso(yield* DateTime.now),
        })}
        ON CONFLICT (id) DO UPDATE SET local_path = excluded.local_path
      `.pipe(Effect.orDie)

      const list = selectAll().pipe(
        Effect.orDie,
        Effect.flatMap((rows) =>
          Effect.forEach(rows, (row) => withEffective(toProject(row)), { concurrency: 8 }),
        ),
        Effect.withSpan("ProjectService.list"),
      )

      const get = Effect.fn("ProjectService.get")(function* (projectId: string) {
        const row = yield* selectById(projectId).pipe(Effect.orDie)
        if (Option.isNone(row)) return yield* new ProjectNotFound({ projectId })
        return yield* withEffective(toProject(row.value))
      })

      const editable = (projectId: string) =>
        isNoProject(projectId) ? Effect.fail(new ProjectNotFound({ projectId })) : get(projectId)

      const repoConfig = Effect.fn("ProjectService.repoConfig")(function* (projectId: string) {
        const project = yield* editable(projectId)
        const file = yield* readRepoFile(project.localPath)
        const trusted = trustedFor(project.settings, file)
        return {
          path: file.path,
          found: file.found,
          config: file.config ?? null,
          error: file.error,
          hash: file.hash,
          trusted,
          changedSinceTrust: project.settings.trustedRepoConfig !== null && file.found && !trusted,
          effective: mergeRepoConfig(project.settings, file.config, trusted),
        } satisfies RepoConfigState
      })

      const trustRepoConfig = Effect.fn("ProjectService.trustRepoConfig")(function* (
        projectId: string,
        hash: string | null,
      ) {
        const project = yield* editable(projectId)
        if (hash !== null) {
          const file = yield* readRepoFile(project.localPath)
          if (file.hash !== hash || file.config === undefined) {
            return yield* new RepoConfigChanged({ projectId })
          }
        }
        return yield* setSettings(projectId, { ...project.settings, trustedRepoConfig: hash })
      })

      const addPermissionRule = Effect.fn("ProjectService.addPermissionRule")(function* (
        projectId: string,
        rule: PermissionRule,
      ) {
        const project = yield* editable(projectId)
        const rules = project.settings.permissionRules
        if (rules.some((each) => sameRule(each, rule))) return project
        const firstOther = rules.findIndex((each) => each.action !== "deny")
        const at = firstOther === -1 ? rules.length : firstOther
        return yield* setSettings(projectId, {
          ...project.settings,
          permissionRules: [...rules.slice(0, at), rule, ...rules.slice(at)],
        })
      })

      const listFolders = Effect.fn("ProjectService.listFolders")(function* (
        folder: string,
        prefix: string,
      ) {
        const dir = expandHome(folder, homedir())
        const wanted = prefix.toLowerCase()
        const hidden = prefix.startsWith(".")
        const names = yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []))
        const candidates = names
          .filter(
            (name) => name.toLowerCase().startsWith(wanted) && (hidden || !name.startsWith(".")),
          )
          .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }))
          .slice(0, MAX_CANDIDATES)
        const isFolder = (name: string) =>
          fs.stat(join(dir, name)).pipe(
            Effect.map((info) => info.type === "Directory"),
            Effect.orElseSucceed(() => false),
          )
        const folders = yield* Effect.filter(candidates, isFolder, { concurrency: 16 })
        return yield* Effect.forEach(
          folders.slice(0, MAX_FOLDERS),
          (name) =>
            fs.exists(join(dir, name, ".git")).pipe(
              Effect.orElseSucceed(() => false),
              Effect.map((isRepository): FolderEntry => ({ name, isRepository })),
            ),
          { concurrency: 16 },
        )
      })

      // Worktrees and submodules have a .git file, so only a .git folder counts as a repository.
      const addableFolders = Effect.fn("ProjectService.addableFolders")(function* (
        used: ReadonlyArray<UsedFolder>,
      ) {
        const home = homedir()
        const added = yield* list
        const newest = [...used].sort((a, b) => b.lastUsed - a.lastUsed)
        const found: Array<RecentFolder & { readonly root: string }> = []
        const seen = new Set<string>()
        for (const { path, lastUsed } of newest) {
          if (found.length === MAX_RECENT_FOLDERS) break
          if (seen.has(path)) continue
          seen.add(path)
          const root = yield* git.repositoryRoot(path).pipe(Effect.orElseSucceed(() => undefined))
          if (
            root === undefined ||
            samePath(root, home) ||
            found.some((folder) => samePath(folder.root, root)) ||
            added.some((project) => samePath(project.localPath, root))
          ) {
            continue
          }
          const isRepository = yield* fs.stat(join(root, ".git")).pipe(
            Effect.map((info) => info.type === "Directory"),
            Effect.orElseSucceed(() => false),
          )
          if (!isRepository) continue
          found.push({
            root,
            name: basename(root),
            path: shortenHome(root, home),
            usedAt: new Date(lastUsed).toISOString(),
          })
        }
        return found.map(({ root: _root, ...folder }) => folder)
      })

      const addLocal = Effect.fn("ProjectService.addLocal")(function* (path: string) {
        const trimmed = expandHome(path.trim(), homedir())
        const isDirectory = yield* fs.stat(trimmed).pipe(
          Effect.map((info) => info.type === "Directory"),
          Effect.catch(() => Effect.succeed(false)),
        )
        if (trimmed === "" || !isDirectory) return yield* new PathNotFound({ path: trimmed })

        const localPath = yield* git.repositoryRoot(trimmed)
        const existing = yield* list
        if (existing.some((project) => samePath(project.localPath, localPath))) {
          return yield* new ProjectAlreadyExists({ localPath })
        }

        const origin = yield* git.originUrl(localPath)
        const gitlabHosts = [(yield* gitlab.credentials).host, GITLAB_DEFAULT_HOST]
        const project: Project = {
          id: ProjectId.make(randomUUID()),
          name: basename(localPath),
          localPath,
          githubFullName: parseGitHubFullName(origin) ?? null,
          gitlab: parseGitLabRemote(origin, gitlabHosts) ?? null,
          defaultBranch: yield* git.defaultBranch(localPath),
          defaultAutonomy: null,
          settings: DEFAULT_PROJECT_SETTINGS,
          createdAt: DateTime.formatIso(yield* DateTime.now),
        }
        yield* sql`
          INSERT INTO projects ${sql.insert({
            id: project.id,
            name: project.name,
            local_path: project.localPath,
            github_full_name: project.githubFullName,
            gitlab_host: project.gitlab?.host ?? null,
            gitlab_full_path: project.gitlab?.fullPath ?? null,
            default_branch: project.defaultBranch,
            created_at: project.createdAt,
          })}
        `.pipe(Effect.orDie)

        return yield* withEffective(project)
      })

      const sessionWorktrees = SqlSchema.findAll({
        Request: Schema.String,
        Result: Schema.Struct({ id: Schema.String, worktree_path: Schema.String }),
        execute: (projectId) =>
          sql`SELECT id, worktree_path FROM sessions WHERE project_id = ${projectId}`,
      })

      const setDefaultAutonomy = Effect.fn("ProjectService.setDefaultAutonomy")(function* (
        projectId: string,
        autonomy: Autonomy | null,
      ) {
        const project = yield* editable(projectId)
        yield* sql`UPDATE projects SET default_autonomy = ${autonomy} WHERE id = ${projectId}`.pipe(
          Effect.orDie,
        )
        return yield* withEffective({ ...project, defaultAutonomy: autonomy })
      })

      const rename = Effect.fn("ProjectService.rename")(function* (
        projectId: string,
        name: string,
      ) {
        const project = yield* editable(projectId)
        const trimmed = name.trim()
        if (trimmed === "" || trimmed === project.name) return project
        yield* sql`UPDATE projects SET name = ${trimmed} WHERE id = ${projectId}`.pipe(Effect.orDie)
        return yield* withEffective({ ...project, name: trimmed })
      })

      const environment = (projectId: string) =>
        Effect.andThen(editable(projectId), () => readProjectEnvironment(fs, config, projectId))

      const setEnvironment = (projectId: string, next: ProjectEnvironment) =>
        Effect.andThen(editable(projectId), () =>
          writeProjectEnvironment(fs, config, projectId, next),
        )

      const setSettings = Effect.fn("ProjectService.setSettings")(function* (
        projectId: string,
        settings: ProjectSettings,
      ) {
        const project = yield* editable(projectId)
        const setupScript = settings.setupScript?.trim() ? settings.setupScript : null
        const checkScript = settings.checkScript?.trim() ? settings.checkScript : null
        const teardownScript = settings.teardownScript?.trim() ? settings.teardownScript : null
        const next: ProjectSettings = { ...settings, setupScript, checkScript, teardownScript }
        yield* sql`UPDATE projects SET settings_json = ${encodeSettings(next)} WHERE id = ${projectId}`.pipe(
          Effect.orDie,
        )
        return yield* withEffective({ ...project, settings: next })
      })

      const remove = Effect.fn("ProjectService.remove")(function* (projectId: string) {
        const project = yield* editable(projectId)
        const worktrees = yield* sessionWorktrees(projectId).pipe(Effect.orDie)
        yield* Effect.forEach(
          worktrees.filter((row) => isInsideDir(config.worktreesDir, row.worktree_path)),
          (row) =>
            git.worktreeRemove(project.localPath, row.worktree_path).pipe(
              Effect.catch((error) =>
                Effect.logWarning("could not remove a session worktree", {
                  path: row.worktree_path,
                  error: error.message,
                }),
              ),
            ),
          { discard: true },
        )
        yield* Effect.gen(function* () {
          yield* sql`DELETE FROM terminal_commands WHERE project_id = ${projectId}
            OR session_id IN (SELECT id FROM sessions WHERE project_id = ${projectId})`
          yield* sql`DELETE FROM search_index WHERE session_id IN (SELECT id FROM sessions WHERE project_id = ${projectId})`
          yield* sql`DELETE FROM projects WHERE id = ${projectId}`
        }).pipe(sql.withTransaction, Effect.orDie)
        yield* removeProjectEnvironment(fs, config, projectId)
        yield* Effect.forEach(
          worktrees,
          (row) =>
            Effect.forEach(
              [config.attachmentsDir, config.screenshotsDir, config.capturesDir],
              (root) => {
                const dir = join(root, row.id)
                return isInsideDir(root, dir)
                  ? fs.remove(dir, { recursive: true }).pipe(Effect.ignore)
                  : Effect.void
              },
              { discard: true },
            ),
          { discard: true },
        )
      })

      const readIcon = (root: string, relativePath: string) =>
        Effect.gen(function* () {
          const mimeType = iconMimeType(relativePath)
          if (mimeType === undefined) return undefined
          const path = join(root, ...relativePath.split("/"))
          const info = yield* fs.stat(path).pipe(Effect.option)
          if (Option.isNone(info) || info.value.type !== "File") return undefined
          if (Number(info.value.size) > MAX_ICON_BYTES) return undefined
          const real = yield* fs.realPath(path).pipe(Effect.option)
          const realRoot = yield* fs.realPath(root).pipe(Effect.option)
          if (
            Option.isNone(real) ||
            Option.isNone(realRoot) ||
            !isInsideDir(realRoot.value, real.value)
          ) {
            return undefined
          }
          const bytes = yield* fs.readFile(path).pipe(Effect.option)
          if (Option.isNone(bytes)) return undefined
          return { mimeType, base64: Buffer.from(bytes.value).toString("base64") }
        })

      const workspaceNames = (root: string, folder: string) =>
        fs.readDirectory(join(root, folder)).pipe(
          Effect.map((names) => names.slice(0, 50)),
          Effect.orElseSucceed((): ReadonlyArray<string> => []),
        )

      const icon = Effect.fn("ProjectService.icon")(function* (projectId: string) {
        if (isNoProject(projectId)) return null
        const project = yield* get(projectId)
        const workspaces = yield* Effect.forEach(WORKSPACE_ROOTS, (root) =>
          Effect.map(workspaceNames(project.localPath, root), (names) => ({ root, names })),
        )
        for (const candidate of iconCandidates(workspaces)) {
          const found = yield* readIcon(project.localPath, candidate)
          if (found !== undefined) return found
        }
        return null
      })

      const discoverChecks = Effect.fn("ProjectService.discoverChecks")(function* (
        projectId: string,
      ) {
        if (isNoProject(projectId)) return { suggestions: [] } satisfies DiscoveredChecks
        const project = yield* get(projectId)
        return yield* discoverProjectChecks(project.localPath)
      })

      const cloneInto = Effect.fn("ProjectService.cloneInto")(function* (
        cloneUrl: string,
        target: string,
        env: Record<string, string>,
      ) {
        if (!isInsideDir(config.reposDir, target)) {
          return yield* new CloneTargetExists({ path: target })
        }
        const projects = yield* list
        if (projects.some((project) => samePath(project.localPath, target))) {
          return yield* new ProjectAlreadyExists({ localPath: target })
        }
        if (yield* fs.exists(target).pipe(Effect.orElseSucceed(() => true))) {
          return yield* new CloneTargetExists({ path: target })
        }
        yield* fs.makeDirectory(dirname(target), { recursive: true }).pipe(Effect.orDie)

        const progress = git
          .clone(cloneUrl, target, env)
          .pipe(Stream.map((line): CloneEvent => ({ _tag: "Progress", line })))
        const added = Stream.fromEffect(
          addLocal(target).pipe(Effect.map((project): CloneEvent => ({ _tag: "Cloned", project }))),
        )
        return Stream.concat(progress, added).pipe(
          Stream.onExit((exit) =>
            exit._tag === "Success"
              ? Effect.void
              : fs.remove(target, { recursive: true }).pipe(Effect.ignore),
          ),
        )
      })

      const cloneFromGitHub = (fullName: string) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const repo = yield* github.getRepo(fullName)
            const env = credentialEnv("https://github.com", "x-access-token", yield* github.token)
            return yield* cloneInto(
              repo.cloneUrl,
              join(config.reposDir, repo.owner, repo.name),
              env,
            )
          }),
        )

      const cloneFromGitLab = (fullPath: string) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const repo = yield* gitlab.getRepo(fullPath)
            const { host, token } = yield* gitlab.credentials
            const env = credentialEnv(`https://${host}`, "oauth2", token)
            return yield* cloneInto(
              repo.cloneUrl,
              join(config.reposDir, host.replace(":", "_"), ...repo.fullPath.split("/")),
              env,
            )
          }),
        )

      return ProjectService.of({
        list,
        get,
        addLocal,
        listFolders,
        addableFolders,
        setDefaultAutonomy,
        rename,
        setSettings,
        discoverChecks,
        repoConfig,
        trustRepoConfig,
        addPermissionRule,
        environment,
        setEnvironment,
        remove,
        icon,
        cloneFromGitHub,
        cloneFromGitLab,
      })
    }),
  )
}
