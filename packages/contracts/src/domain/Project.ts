import { Effect, Schema } from "effect"
import { CheckSuite, MAX_CHECK_SUITES } from "./Checks.ts"
import { NO_SPEND_CAPS, PermissionRule, PermissionRules, SpendCaps } from "./Guardrails.ts"
import { Autonomy } from "./Policy.ts"
import { ModelDefault } from "./Provider.ts"
import { MergeMethod } from "./PullRequest.ts"
import { DEFAULT_SENSITIVE_PATHS, SensitivePaths } from "./Sensitive.ts"

export const ProjectId = Schema.String.pipe(Schema.brand("ProjectId"))
export type ProjectId = typeof ProjectId.Type

export const WorktreeOnEnd = Schema.Literals(["ask", "keep", "remove"])
export type WorktreeOnEnd = typeof WorktreeOnEnd.Type

export const DEFAULT_BRANCH_PREFIX = "humanity/"

export const MAX_SETUP_SCRIPT_LENGTH = 4_000

export const isBranchPrefix = (prefix: string): boolean =>
  prefix === "" ||
  (/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(prefix) &&
    !prefix.includes("..") &&
    !prefix.includes("//") &&
    !/\.lock(\/|$)/.test(prefix) &&
    !/(^|\/)\./.test(prefix) &&
    prefix.length <= 40)

export const BranchPrefix = Schema.String.check(Schema.makeFilter(isBranchPrefix))

export const MAX_COPIED_FILES = 50

export const isCopiedFilePattern = (pattern: string): boolean => {
  const trimmed = pattern.trim()
  if (trimmed === "" || trimmed.length > 200) return false
  if (/^([A-Za-z]:|[\\/]|~)/.test(trimmed)) return false
  return !trimmed
    .split(/[\\/]/)
    .some((segment) => segment === ".." || segment.toLowerCase() === ".git")
}

export const CopiedFiles = Schema.Array(
  Schema.String.check(Schema.makeFilter(isCopiedFilePattern)),
).check(Schema.isMaxLength(MAX_COPIED_FILES))

export const ProjectSettings = Schema.Struct({
  defaultModel: Schema.NullOr(ModelDefault),
  defaultPresetId: Schema.NullOr(Schema.String),
  worktreeForNewThreads: Schema.Boolean,
  setupScript: Schema.NullOr(Schema.String.check(Schema.isMaxLength(MAX_SETUP_SCRIPT_LENGTH))),
  teardownScript: Schema.NullOr(Schema.String.check(Schema.isMaxLength(MAX_SETUP_SCRIPT_LENGTH))),
  copyIgnoredFiles: CopiedFiles,
  checkScript: Schema.NullOr(Schema.String.check(Schema.isMaxLength(MAX_SETUP_SCRIPT_LENGTH))),
  checks: Schema.Array(CheckSuite).check(Schema.isMaxLength(MAX_CHECK_SUITES)),
  autoVerify: Schema.Boolean,
  branchPrefix: BranchPrefix,
  mergeMethod: Schema.NullOr(MergeMethod),
  draftPullRequests: Schema.Boolean,
  worktreeOnEnd: WorktreeOnEnd,
  trustRepositorySettings: Schema.Boolean,
  sensitivePaths: SensitivePaths,
  /** The MCP servers this project turns on or off for itself, by name. */
  mcpServers: Schema.Record(Schema.String, Schema.Boolean),
  /** The skills this project turns on or off for itself, by name. */
  skills: Schema.Record(Schema.String, Schema.Boolean),
  trustedRepoConfig: Schema.NullOr(Schema.String),
  permissionRules: PermissionRules,
  spendCaps: SpendCaps,
})
export type ProjectSettings = typeof ProjectSettings.Type

export const DEFAULT_PROJECT_SETTINGS: ProjectSettings = {
  defaultModel: null,
  defaultPresetId: null,
  worktreeForNewThreads: false,
  setupScript: null,
  teardownScript: null,
  copyIgnoredFiles: [],
  checkScript: null,
  checks: [],
  autoVerify: false,
  branchPrefix: DEFAULT_BRANCH_PREFIX,
  mergeMethod: null,
  draftPullRequests: false,
  worktreeOnEnd: "ask",
  trustRepositorySettings: false,
  sensitivePaths: DEFAULT_SENSITIVE_PATHS,
  mcpServers: {},
  skills: {},
  trustedRepoConfig: null,
  permissionRules: [],
  spendCaps: NO_SPEND_CAPS,
}

export const StoredProjectSettings = Schema.Struct({
  defaultModel: Schema.NullOr(ModelDefault).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null)),
  ),
  defaultPresetId: Schema.NullOr(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null)),
  ),
  worktreeForNewThreads: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  setupScript: Schema.NullOr(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null)),
  ),
  teardownScript: Schema.NullOr(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null)),
  ),
  copyIgnoredFiles: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([])),
  ),
  checkScript: Schema.NullOr(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null)),
  ),
  checks: Schema.Array(CheckSuite).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  autoVerify: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  branchPrefix: BranchPrefix.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(DEFAULT_BRANCH_PREFIX)),
  ),
  mergeMethod: Schema.NullOr(MergeMethod).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  draftPullRequests: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  worktreeOnEnd: WorktreeOnEnd.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed<WorktreeOnEnd>("ask")),
  ),
  trustRepositorySettings: Schema.Boolean.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(false)),
  ),
  sensitivePaths: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(DEFAULT_SENSITIVE_PATHS)),
  ),
  mcpServers: Schema.Record(Schema.String, Schema.Boolean).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed({})),
  ),
  skills: Schema.Record(Schema.String, Schema.Boolean).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed({})),
  ),
  trustedRepoConfig: Schema.NullOr(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null)),
  ),
  permissionRules: Schema.Array(PermissionRule).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([])),
  ),
  spendCaps: SpendCaps.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NO_SPEND_CAPS))),
})

export const MAX_PROJECT_NAME_LENGTH = 80

export const Project = Schema.Struct({
  id: ProjectId,
  name: Schema.String,
  localPath: Schema.String,
  githubFullName: Schema.NullOr(Schema.String),
  gitlab: Schema.NullOr(Schema.Struct({ host: Schema.String, fullPath: Schema.String })),
  defaultBranch: Schema.String,
  defaultAutonomy: Schema.NullOr(Autonomy),
  settings: ProjectSettings,
  effectiveSettings: Schema.optional(ProjectSettings),
  createdAt: Schema.String,
})
export type Project = typeof Project.Type

export const NO_PROJECT_ID = ProjectId.make("no-project")

export const NO_PROJECT: Project = {
  id: NO_PROJECT_ID,
  name: "No project",
  localPath: "",
  githubFullName: null,
  gitlab: null,
  defaultBranch: "",
  defaultAutonomy: null,
  settings: DEFAULT_PROJECT_SETTINGS,
  createdAt: "",
}

export const isNoProject = (projectId: string | undefined): boolean => projectId === NO_PROJECT_ID

export const FolderEntry = Schema.Struct({
  name: Schema.String,
  isRepository: Schema.Boolean,
})
export type FolderEntry = typeof FolderEntry.Type

export const RecentFolder = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  usedAt: Schema.String,
})
export type RecentFolder = typeof RecentFolder.Type

export const ProjectIcon = Schema.Struct({
  mimeType: Schema.String,
  base64: Schema.String,
})
export type ProjectIcon = typeof ProjectIcon.Type
