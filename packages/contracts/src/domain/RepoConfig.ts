import { Exit, Schema } from "effect"
import { CheckSuite, MAX_CHECK_SUITES } from "./Checks.ts"
import {
  BranchPrefix,
  CopiedFiles,
  DEFAULT_BRANCH_PREFIX,
  MAX_SETUP_SCRIPT_LENGTH,
  ProjectSettings,
} from "./Project.ts"
import { ModelDefault } from "./Provider.ts"
import { MergeMethod } from "./PullRequest.ts"

export const REPO_CONFIG_FILE = ".humanity.json"

export const MAX_REPO_CONFIG_BYTES = 64 * 1024

const Script = Schema.String.check(Schema.isMaxLength(MAX_SETUP_SCRIPT_LENGTH))

export const RepoConfig = Schema.Struct({
  setupScript: Schema.optional(Script),
  teardownScript: Schema.optional(Script),
  copyIgnoredFiles: Schema.optional(CopiedFiles),
  checks: Schema.optional(Schema.Array(CheckSuite).check(Schema.isMaxLength(MAX_CHECK_SUITES))),
  branchPrefix: Schema.optional(BranchPrefix),
  sensitivePaths: Schema.optional(Schema.Array(Schema.String).check(Schema.isMaxLength(100))),
  defaultModel: Schema.optional(ModelDefault),
  mergeMethod: Schema.optional(MergeMethod),
  draftPullRequests: Schema.optional(Schema.Boolean),
})
export type RepoConfig = typeof RepoConfig.Type

export const RepoConfigState = Schema.Struct({
  path: Schema.String,
  found: Schema.Boolean,
  config: Schema.NullOr(RepoConfig),
  error: Schema.NullOr(Schema.String),
  hash: Schema.NullOr(Schema.String),
  trusted: Schema.Boolean,
  changedSinceTrust: Schema.Boolean,
  effective: ProjectSettings,
})
export type RepoConfigState = typeof RepoConfigState.Type

const decodeConfig = Schema.decodeUnknownExit(RepoConfig)

export const parseRepoConfig = (
  text: string,
): { readonly config: RepoConfig } | { readonly error: string } => {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (cause) {
    return {
      error: `It is not valid JSON: ${cause instanceof Error ? cause.message : "parse failed"}`,
    }
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { error: "It must hold one JSON object." }
  }
  const decoded = decodeConfig(raw)
  if (Exit.isSuccess(decoded)) return { config: decoded.value }
  return { error: "Some values are not valid; nothing from the file is used until they are fixed." }
}

export const repoScriptsOf = (
  config: RepoConfig,
): ReadonlyArray<{ label: string; text: string }> => [
  ...(config.setupScript?.trim() ? [{ label: "setupScript", text: config.setupScript }] : []),
  ...(config.teardownScript?.trim()
    ? [{ label: "teardownScript", text: config.teardownScript }]
    : []),
  ...(config.checks ?? []).map((suite) => ({ label: `checks.${suite.name}`, text: suite.command })),
]

const union = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) => [
  ...a,
  ...b.filter((each) => !a.includes(each)),
]

export const mergeRepoConfig = (
  local: ProjectSettings,
  repo: RepoConfig | undefined,
  trusted: boolean,
): ProjectSettings => {
  const sensitivePaths = union(local.sensitivePaths, repo?.sensitivePaths ?? [])
  if (repo === undefined || !trusted) return { ...local, sensitivePaths }
  return {
    ...local,
    setupScript: local.setupScript ?? (repo.setupScript?.trim() ? repo.setupScript : null),
    teardownScript:
      local.teardownScript ?? (repo.teardownScript?.trim() ? repo.teardownScript : null),
    copyIgnoredFiles:
      local.copyIgnoredFiles.length > 0 ? local.copyIgnoredFiles : (repo.copyIgnoredFiles ?? []),
    checks:
      local.checks.length > 0 || local.checkScript !== null ? local.checks : (repo.checks ?? []),
    branchPrefix:
      local.branchPrefix !== DEFAULT_BRANCH_PREFIX
        ? local.branchPrefix
        : (repo.branchPrefix ?? local.branchPrefix),
    defaultModel: local.defaultModel ?? repo.defaultModel ?? null,
    mergeMethod: local.mergeMethod ?? repo.mergeMethod ?? null,
    draftPullRequests: local.draftPullRequests || (repo.draftPullRequests ?? false),
    sensitivePaths,
  }
}

export const effectiveSettingsOf = (project: {
  readonly settings: ProjectSettings
  readonly effectiveSettings?: ProjectSettings | undefined
}): ProjectSettings => project.effectiveSettings ?? project.settings
