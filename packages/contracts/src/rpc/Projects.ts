import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { DiscoveredChecks } from "../domain/Checks.ts"
import { ProjectEnvironment } from "../domain/Environment.ts"
import { CloneEvent, GitHubFullName } from "../domain/GitHub.ts"
import { GitLabFullPath } from "../domain/GitLab.ts"
import { Autonomy } from "../domain/Policy.ts"
import { PermissionRule } from "../domain/Guardrails.ts"
import { RepoConfigState } from "../domain/RepoConfig.ts"
import {
  FolderEntry,
  MAX_PROJECT_NAME_LENGTH,
  Project,
  ProjectIcon,
  ProjectId,
  ProjectSettings,
  RecentFolder,
} from "../domain/Project.ts"
import {
  CloneTargetExists,
  EnvironmentInvalid,
  GitCommandFailed,
  GitHubNotAuthenticated,
  GitHubRateLimited,
  GitHubRequestFailed,
  GitLabNotAuthenticated,
  GitLabRateLimited,
  GitLabRequestFailed,
  GitNotARepository,
  GitNotInstalled,
  PathNotFound,
  ProjectAlreadyExists,
  ProjectNotFound,
  RepoConfigChanged,
} from "../Errors.ts"

export const ProjectsRpcs = RpcGroup.make(
  Rpc.make("Projects.list", {
    success: Schema.Array(Project),
  }),
  Rpc.make("Projects.addLocal", {
    payload: { path: Schema.String },
    success: Project,
    error: Schema.Union([
      PathNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
      ProjectAlreadyExists,
    ]),
  }),
  Rpc.make("Projects.listFolders", {
    payload: { folder: Schema.String, prefix: Schema.String },
    success: Schema.Array(FolderEntry),
  }),
  Rpc.make("Projects.recentFolders", {
    success: Schema.Array(RecentFolder),
  }),
  Rpc.make("Projects.cloneFromGitHub", {
    payload: { fullName: GitHubFullName },
    success: CloneEvent,
    error: Schema.Union([
      GitHubNotAuthenticated,
      GitHubRateLimited,
      GitHubRequestFailed,
      CloneTargetExists,
      ProjectAlreadyExists,
      PathNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
    ]),
    stream: true,
  }),
  Rpc.make("Projects.cloneFromGitLab", {
    payload: { fullPath: GitLabFullPath },
    success: CloneEvent,
    error: Schema.Union([
      GitLabNotAuthenticated,
      GitLabRateLimited,
      GitLabRequestFailed,
      CloneTargetExists,
      ProjectAlreadyExists,
      PathNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
    ]),
    stream: true,
  }),
  Rpc.make("Projects.remove", {
    payload: { projectId: ProjectId },
    error: ProjectNotFound,
  }),
  Rpc.make("Projects.icon", {
    payload: { projectId: ProjectId },
    success: Schema.NullOr(ProjectIcon),
    error: ProjectNotFound,
  }),
  Rpc.make("Projects.setDefaultAutonomy", {
    payload: { projectId: ProjectId, autonomy: Schema.NullOr(Autonomy) },
    success: Project,
    error: ProjectNotFound,
  }),
  Rpc.make("Projects.rename", {
    payload: {
      projectId: ProjectId,
      name: Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(MAX_PROJECT_NAME_LENGTH)),
    },
    success: Project,
    error: ProjectNotFound,
  }),
  Rpc.make("Projects.setSettings", {
    payload: { projectId: ProjectId, settings: ProjectSettings },
    success: Project,
    error: ProjectNotFound,
  }),
  Rpc.make("Projects.discoverChecks", {
    payload: { projectId: ProjectId },
    success: DiscoveredChecks,
    error: ProjectNotFound,
  }),
  Rpc.make("Projects.repoConfig", {
    payload: { projectId: ProjectId },
    success: RepoConfigState,
    error: ProjectNotFound,
  }),
  Rpc.make("Projects.trustRepoConfig", {
    payload: { projectId: ProjectId, hash: Schema.NullOr(Schema.String) },
    success: Project,
    error: Schema.Union([ProjectNotFound, RepoConfigChanged]),
  }),
  Rpc.make("Projects.addPermissionRule", {
    payload: { projectId: ProjectId, rule: PermissionRule },
    success: Project,
    error: ProjectNotFound,
  }),
  Rpc.make("Projects.environment", {
    payload: { projectId: ProjectId },
    success: ProjectEnvironment,
    error: Schema.Union([ProjectNotFound, EnvironmentInvalid]),
  }),
  Rpc.make("Projects.setEnvironment", {
    payload: { projectId: ProjectId, environment: ProjectEnvironment },
    success: ProjectEnvironment,
    error: Schema.Union([ProjectNotFound, EnvironmentInvalid]),
  }),
)
