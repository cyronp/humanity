import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  BranchPublication,
  MergePullRequest,
  NewPullRequest,
  PullRequest,
  PullRequestFeed,
  PullRequestFiles,
  PullRequestReview,
  SyncResult,
  SyncStatus,
} from "../domain/PullRequest.ts"
import { ForgeAddress, ForgeCard, ForgeLookup } from "../domain/ForgeCard.ts"
import { BranchComparison } from "../domain/Git.ts"
import { CheckLog, ForgeIssueDetail, IssueList } from "../domain/Issue.ts"
import { ProjectId } from "../domain/Project.ts"
import { SessionId } from "../domain/Session.ts"
import {
  GitCommandFailed,
  GitHubNotAuthenticated,
  GitHubRateLimited,
  GitHubRequestFailed,
  GitLabNotAuthenticated,
  GitLabRateLimited,
  GitLabRequestFailed,
  GitNotARepository,
  GitNotInstalled,
  GitRefNotFound,
  ProjectNotFound,
  PullRequestUnavailable,
  SecretsFound,
  SessionNotFound,
  SyncUnavailable,
  WritingUnavailable,
} from "../Errors.ts"

const Base = [
  SessionNotFound,
  ProjectNotFound,
  GitNotARepository,
  GitNotInstalled,
  GitCommandFailed,
]
const Forge = [
  GitHubNotAuthenticated,
  GitHubRateLimited,
  GitHubRequestFailed,
  GitLabNotAuthenticated,
  GitLabRateLimited,
  GitLabRequestFailed,
]

export const PullRequestsRpcs = RpcGroup.make(
  Rpc.make("PullRequests.issues", {
    payload: { projectId: ProjectId },
    success: IssueList,
    error: Schema.Union([
      ProjectNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
      ...Forge,
    ]),
  }),
  Rpc.make("PullRequests.issue", {
    payload: { projectId: ProjectId, number: Schema.Int },
    success: ForgeIssueDetail,
    error: Schema.Union([
      ProjectNotFound,
      GitNotARepository,
      GitNotInstalled,
      GitCommandFailed,
      ...Forge,
      PullRequestUnavailable,
    ]),
  }),
  Rpc.make("PullRequests.home", {
    payload: { projectId: ProjectId },
    success: Schema.NullOr(ForgeAddress),
    error: Schema.Union([ProjectNotFound, GitNotARepository, GitNotInstalled, GitCommandFailed]),
  }),
  Rpc.make("PullRequests.lookup", {
    payload: { link: ForgeLookup },
    success: ForgeCard,
    error: Schema.Union([...Forge, PullRequestUnavailable]),
  }),
  Rpc.make("PullRequests.checkLog", {
    payload: { sessionId: SessionId, name: Schema.String },
    success: CheckLog,
    error: Schema.Union([...Base, ...Forge, PullRequestUnavailable]),
  }),
  Rpc.make("PullRequests.publication", {
    payload: { sessionId: SessionId },
    success: BranchPublication,
    error: Schema.Union(Base),
  }),
  Rpc.make("PullRequests.push", {
    payload: { sessionId: SessionId, allowSecrets: Schema.optional(Schema.Boolean) },
    success: BranchPublication,
    error: Schema.Union([...Base, PullRequestUnavailable, SecretsFound]),
  }),
  Rpc.make("PullRequests.compare", {
    payload: { sessionId: SessionId, base: Schema.String },
    success: BranchComparison,
    error: Schema.Union([...Base, GitRefNotFound, PullRequestUnavailable]),
  }),
  Rpc.make("PullRequests.writeDescription", {
    payload: { sessionId: SessionId, base: Schema.String },
    success: Schema.Struct({ title: Schema.String, body: Schema.String }),
    error: Schema.Union([...Base, GitRefNotFound, PullRequestUnavailable, WritingUnavailable]),
  }),
  Rpc.make("PullRequests.create", {
    payload: {
      sessionId: SessionId,
      pullRequest: NewPullRequest,
      allowSecrets: Schema.optional(Schema.Boolean),
    },
    success: PullRequest,
    error: Schema.Union([...Base, ...Forge, PullRequestUnavailable, SecretsFound]),
  }),
  Rpc.make("PullRequests.merge", {
    payload: { sessionId: SessionId, merge: MergePullRequest },
    success: PullRequest,
    error: Schema.Union([...Base, ...Forge, PullRequestUnavailable]),
  }),
  Rpc.make("PullRequests.mergeWhenReady", {
    payload: { sessionId: SessionId, merge: Schema.NullOr(MergePullRequest) },
    error: Schema.Union([...Base, ...Forge, PullRequestUnavailable]),
  }),
  Rpc.make("PullRequests.setOpen", {
    payload: { sessionId: SessionId, open: Schema.Boolean },
    success: PullRequest,
    error: Schema.Union([...Base, ...Forge, PullRequestUnavailable]),
  }),
  Rpc.make("PullRequests.setDraft", {
    payload: { sessionId: SessionId, draft: Schema.Boolean },
    success: PullRequest,
    error: Schema.Union([...Base, ...Forge, PullRequestUnavailable]),
  }),
  Rpc.make("PullRequests.files", {
    payload: { sessionId: SessionId },
    success: PullRequestFiles,
    error: Schema.Union([...Base, ...Forge, PullRequestUnavailable]),
  }),
  Rpc.make("PullRequests.review", {
    payload: { sessionId: SessionId, review: PullRequestReview },
    success: PullRequest,
    error: Schema.Union([...Base, ...Forge, PullRequestUnavailable]),
  }),
  Rpc.make("PullRequests.reply", {
    payload: { sessionId: SessionId, commentId: Schema.String, body: Schema.NonEmptyString },
    error: Schema.Union([...Base, ...Forge, PullRequestUnavailable]),
  }),
  Rpc.make("PullRequests.watch", {
    payload: { sessionId: SessionId },
    success: PullRequestFeed,
    error: Schema.Union(Base),
    stream: true,
  }),
  Rpc.make("PullRequests.stopWatching", {
    payload: { sessionId: SessionId },
    error: Schema.Union(Base),
  }),
  Rpc.make("PullRequests.refresh", {
    payload: { sessionId: SessionId },
    error: Schema.Union(Base),
  }),
  Rpc.make("PullRequests.syncStatus", {
    payload: { sessionId: SessionId, fetch: Schema.Boolean },
    success: SyncStatus,
    error: Schema.Union(Base),
  }),
  Rpc.make("PullRequests.sync", {
    payload: { sessionId: SessionId, allowSecrets: Schema.optional(Schema.Boolean) },
    success: SyncResult,
    error: Schema.Union([...Base, SyncUnavailable, SecretsFound]),
  }),
)
