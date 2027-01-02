import { parsePullRequestText, pullRequestPrompt } from "../agent/writing.ts"
import {
  UNCOMMITTED_SHA,
  WritingUnavailable,
  type CheckLog,
  ciStateOf,
  type ForgeAddress,
  type ForgeCard,
  type ForgeLookup,
  type ForgeIssueDetail,
  type IssueList,
  tailOfLog,
  type BranchCommits,
  type BranchComparison,
  type BranchPublication,
  type CommitSummary,
  effectiveSettingsOf,
  forgeTerms,
  GitNotARepository,
  isNoProject,
  type GitRefNotFound,
  GITLAB_DEFAULT_HOST,
  type ReviewVerdict,
  type MergePullRequest,
  type NewPullRequest,
  type Project,
  type ProjectNotFound,
  type PullRequest,
  type PullRequestFiles,
  type PullRequestReview,
  type PullRequestFeed,
  PullRequestUnavailable,
  type PullRequestWatchUntil,
  type TurnChangesUnavailable,
  type WorkingTreeDiff,
  SecretsFound,
  type RepoStatus,
  type Session,
  type SessionNotFound,
  type SyncResult,
  type SyncStatus,
  SyncUnavailable,
  plural,
} from "@humanity/contracts"
import {
  Cache,
  Clock,
  Context,
  Effect,
  Fiber,
  Layer,
  Option,
  type PubSub,
  type Scope,
  Semaphore,
  Stream,
} from "effect"
import {
  type ForgeRepo,
  jobIdOf,
  jobOf,
  makeForgeClients,
  type PictureSample,
  sameHost,
} from "./forgeClient.ts"
import { EMPTY_FEED, ForgeSync, type ForgeTarget } from "./ForgeSync.ts"
import type { GitHubError } from "./GitHubService.ts"
import { type GitLabError, GitLabService } from "./GitLabService.ts"
import { type GitError, GitService, parseGitHubFullName, parseGitLabRemote } from "./GitService.ts"
import { scanUnpushed } from "./secretScan.ts"
import { ProjectService } from "./ProjectService.ts"
import {
  checksState,
  makeChecksSettled,
  PullRequestWatches,
  PullRequestWatchPace,
} from "./PullRequestWatches.ts"
import { MERGED_HOW, ReadyMerges } from "./ReadyMerges.ts"
import { placeReviewComments } from "./reviewPlacement.ts"
import type { LoggedCommit } from "./gitParsers.ts"
import { isBusy, threadBranch } from "./sessionHelpers.ts"
import { ForgeTools, type WatchUntil } from "../forge/agentTools.ts"
import { COMMIT_LIST_LIMIT, SessionService, type ThreadDiffOptions } from "./SessionService.ts"

type Base = SessionNotFound | ProjectNotFound | GitError

type Remote = ForgeRepo & { readonly problem: string | null }

interface Tracking {
  readonly upstream: string | null
  readonly ahead: number
  readonly behind: number
}

const FETCH_FRESH_MS = 60_000

const AGENT_FILE_LIST_LIMIT = 20

interface Fetched {
  readonly at: string
  readonly ms: number
  readonly error: string | null
}

const commits = (count: number) => plural(count, "commit")

const files = (count: number) => plural(count, "file")

const gitProblem = (error: GitError) =>
  error._tag === "GitCommandFailed"
    ? error.stderr
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "")
        .join(" ") || error.message
    : error.message

const overwrittenPaths = (stderr: string) =>
  stderr
    .split("\n")
    .filter((line) => line.startsWith("\t"))
    .map((line) => line.trim())
    .filter((line) => line !== "")

const listPaths = (paths: ReadonlyArray<string>, limit: number) =>
  paths.length <= limit
    ? paths.join(", ")
    : `${paths.slice(0, limit).join(", ")} and ${paths.length - limit} more`

const targetOf = (remote: Remote | null, branch: string | null): ForgeTarget | null => {
  if (remote === null || branch === null || remote.problem !== null) return null
  const { problem: _problem, ...repo } = remote
  return { ...repo, branch }
}

const GITHUB_HOST = "github.com"

const BLAME_PICTURE_WAIT = "2 seconds"

const FRESH_FEED_WAIT = "8 seconds"

export interface ProjectLookup {
  readonly defaultBranch: (session: Session) => Effect.Effect<string>
  readonly target: (session: Session) => Effect.Effect<ForgeTarget | null>
  readonly feed: (session: Session) => Effect.Effect<PullRequestFeed | undefined>
}

export class PullRequestService extends Context.Service<
  PullRequestService,
  {
    readonly publication: (sessionId: string) => Effect.Effect<BranchPublication, Base>
    readonly commits: (sessionId: string) => Effect.Effect<BranchCommits, Base | GitRefNotFound>
    readonly diff: (
      sessionId: string,
      options: Omit<ThreadDiffOptions, "base">,
    ) => Effect.Effect<WorkingTreeDiff, Base | TurnChangesUnavailable>
    readonly blamePictures: (
      sessionId: string,
      authors: ReadonlyArray<PictureSample>,
    ) => Effect.Effect<ReadonlyMap<string, string>>
    readonly compare: (
      sessionId: string,
      base: string,
    ) => Effect.Effect<BranchComparison, Base | GitRefNotFound | PullRequestUnavailable>
    readonly push: (
      sessionId: string,
      allowSecrets?: boolean,
    ) => Effect.Effect<BranchPublication, Base | PullRequestUnavailable | SecretsFound>
    readonly create: (
      sessionId: string,
      pullRequest: NewPullRequest,
      allowSecrets?: boolean,
    ) => Effect.Effect<
      PullRequest,
      Base | GitHubError | GitLabError | PullRequestUnavailable | SecretsFound
    >
    readonly merge: (
      sessionId: string,
      merge: MergePullRequest,
    ) => Effect.Effect<PullRequest, Base | GitHubError | GitLabError | PullRequestUnavailable>
    readonly mergeWhenReady: (
      sessionId: string,
      merge: MergePullRequest | null,
    ) => Effect.Effect<void, Base | GitHubError | GitLabError | PullRequestUnavailable>
    readonly setOpen: (
      sessionId: string,
      open: boolean,
    ) => Effect.Effect<PullRequest, Base | GitHubError | GitLabError | PullRequestUnavailable>
    readonly files: (
      sessionId: string,
    ) => Effect.Effect<PullRequestFiles, Base | GitHubError | GitLabError | PullRequestUnavailable>
    readonly review: (
      sessionId: string,
      review: PullRequestReview,
    ) => Effect.Effect<PullRequest, Base | GitHubError | GitLabError | PullRequestUnavailable>
    readonly reply: (
      sessionId: string,
      commentId: string,
      body: string,
    ) => Effect.Effect<void, Base | GitHubError | GitLabError | PullRequestUnavailable>
    readonly setDraft: (
      sessionId: string,
      draft: boolean,
    ) => Effect.Effect<PullRequest, Base | GitHubError | GitLabError | PullRequestUnavailable>
    readonly issues: (
      projectId: string,
    ) => Effect.Effect<IssueList, ProjectNotFound | GitError | GitHubError | GitLabError>
    readonly issue: (
      projectId: string,
      number: number,
    ) => Effect.Effect<
      ForgeIssueDetail,
      ProjectNotFound | GitError | GitHubError | GitLabError | PullRequestUnavailable
    >
    readonly home: (
      projectId: string,
    ) => Effect.Effect<ForgeAddress | null, ProjectNotFound | GitError>
    readonly lookup: (
      link: ForgeLookup,
    ) => Effect.Effect<ForgeCard, GitHubError | GitLabError | PullRequestUnavailable>
    readonly writeDescription: (
      sessionId: string,
      base: string,
    ) => Effect.Effect<
      { readonly title: string; readonly body: string },
      Base | GitRefNotFound | PullRequestUnavailable | WritingUnavailable
    >
    readonly checkLog: (
      sessionId: string,
      name: string,
    ) => Effect.Effect<CheckLog, Base | GitHubError | GitLabError | PullRequestUnavailable>
    readonly watch: (sessionId: string) => Stream.Stream<PullRequestFeed, Base>
    readonly projectLookup: Effect.Effect<ProjectLookup>
    readonly targetsFor: (
      project: Project,
    ) => Effect.Effect<(branch: string | null) => ForgeTarget | null>
    readonly feedAt: (target: ForgeTarget | null) => PullRequestFeed | undefined
    readonly target: (session: Session) => Effect.Effect<ForgeTarget | null>
    readonly cachedFeed: (session: Session) => Effect.Effect<PullRequestFeed | undefined>
    readonly subscribeFeeds: Effect.Effect<PubSub.Subscription<void>, never, Scope.Scope>
    readonly stopWatching: (sessionId: string) => Effect.Effect<void, Base>
    readonly refresh: (sessionId: string) => Effect.Effect<void, Base>
    readonly syncStatus: (sessionId: string, fetch: boolean) => Effect.Effect<SyncStatus, Base>
    readonly sync: (
      sessionId: string,
      allowSecrets?: boolean,
    ) => Effect.Effect<SyncResult, Base | SyncUnavailable | SecretsFound>
  }
>()("humanity/PullRequestService") {
  static readonly layer = Layer.effect(
    PullRequestService,
    Effect.gen(function* () {
      const sessions = yield* SessionService
      const projects = yield* ProjectService
      const git = yield* GitService
      const gitlab = yield* GitLabService
      const sync = yield* ForgeSync
      const readyMerges = yield* ReadyMerges
      const watches = yield* PullRequestWatches
      const watchPace = yield* PullRequestWatchPace
      const forgeOf = yield* makeForgeClients
      const lastSeen = new Map<
        string,
        { branch: string | null; upstream: string | null; ahead: number }
      >()

      const remoteOf = (project: Project) =>
        Effect.gen(function* () {
          if (project.githubFullName !== null) {
            return {
              forge: "github",
              fullName: project.githubFullName,
              problem: null,
            } satisfies Remote
          }
          const { host } = yield* gitlab.credentials
          let onGitLab = project.gitlab
          if (onGitLab === null) {
            const origin = yield* git.originUrl(project.localPath)
            const fullName = parseGitHubFullName(origin)
            if (fullName !== undefined) {
              return { forge: "github", fullName, problem: null } satisfies Remote
            }
            onGitLab = parseGitLabRemote(origin, [host, GITLAB_DEFAULT_HOST]) ?? null
          }
          if (onGitLab === null) return null
          return {
            forge: "gitlab",
            fullPath: onGitLab.fullPath,
            host: onGitLab.host,
            problem: sameHost(host, onGitLab.host)
              ? null
              : `GitLab is connected to ${host}, but this project is on ${onGitLab.host}. Connect ${onGitLab.host} in Settings → Repositories.`,
          } satisfies Remote
        })

      const trackingOf = (cwd: string, branch: string | null, status: RepoStatus) =>
        branch === null || branch === status.branch
          ? Effect.succeed<Tracking>(status)
          : Effect.map(git.listBranches(cwd), (branches): Tracking => {
              const found = branches.find((each) => !each.isRemote && each.name === branch)
              return {
                upstream: found?.upstream ?? null,
                ahead: found?.ahead ?? 0,
                behind: found?.behind ?? 0,
              }
            })

      const load = (sessionId: string) =>
        Effect.gen(function* () {
          const session = yield* sessions.get(sessionId)
          if (isNoProject(session.projectId)) {
            return yield* new GitNotARepository({ path: session.worktreePath })
          }
          const project = yield* projects.get(session.projectId)
          const status = yield* git.status(session.worktreePath)
          const remote = yield* remoteOf(project)
          const branch = threadBranch(session)
          const tracking = yield* trackingOf(session.worktreePath, branch, status)
          return { session, project, status, remote, branch, tracking }
        })

      type Loaded = Effect.Success<ReturnType<typeof load>>

      const find = (remote: Remote, branch: string) => forgeOf(remote).find(branch)

      const describe = ({
        project,
        status,
        remote,
        branch,
        tracking,
      }: {
        readonly project: Project
        readonly status: RepoStatus
        readonly remote: Remote | null
        readonly branch: string | null
        readonly tracking: Tracking
      }): BranchPublication => ({
        forge: remote?.forge ?? null,
        branch,
        checkedOut: status.branch,
        defaultBranch: project.defaultBranch,
        upstream: tracking.upstream,
        ahead: tracking.ahead,
        behind: tracking.behind,
        uncommitted: branch === null || branch === status.branch ? status.entries.length : 0,
      })

      const notePush = (
        sessionId: string,
        branch: string | null,
        tracking: Tracking,
        remote: Remote | null,
      ) =>
        Effect.suspend(() => {
          const before = lastSeen.get(sessionId)
          lastSeen.set(sessionId, { branch, upstream: tracking.upstream, ahead: tracking.ahead })
          const target = targetOf(remote, branch)
          const pushed =
            before !== undefined &&
            before.branch === branch &&
            tracking.upstream !== null &&
            (before.upstream !== tracking.upstream || tracking.ahead < before.ahead)
          return pushed && target !== null ? sync.changed(target) : Effect.void
        })

      const publication = Effect.fn("PullRequestService.publication")(function* (
        sessionId: string,
      ) {
        const loaded = yield* load(sessionId)
        yield* notePush(sessionId, loaded.branch, loaded.tracking, loaded.remote)
        return describe(loaded)
      })

      const pushEnv = (remote: Remote | null) =>
        remote === null ? Effect.succeed({}) : forgeOf(remote).gitEnv

      const requireIdle = (session: Session) =>
        isBusy(session)
          ? Effect.fail(
              new PullRequestUnavailable({
                reason:
                  "The agent is still working. Wait until it is idle, or interrupt it, before pushing.",
              }),
            )
          : Effect.void

      const requireBranch = (branch: string | null) =>
        branch === null
          ? Effect.fail(
              new PullRequestUnavailable({
                reason:
                  "This thread started on a detached HEAD, so it has no branch of its own. Check out a branch first.",
              }),
            )
          : Effect.succeed(branch)

      const guardPush = (
        cwd: string,
        branch: string,
        project: Project,
        allowSecrets: boolean | undefined,
      ) =>
        Effect.gen(function* () {
          if (allowSecrets === true) return
          const findings = yield* scanUnpushed(
            git,
            cwd,
            branch,
            effectiveSettingsOf(project).sensitivePaths,
          )
          if (findings.length > 0) return yield* new SecretsFound({ action: "push", findings })
        })

      const push = Effect.fn("PullRequestService.push")(function* (
        sessionId: string,
        allowSecrets?: boolean,
      ) {
        const { session, project, remote, branch: own } = yield* load(sessionId)
        yield* requireIdle(session)
        const branch = yield* requireBranch(own)
        yield* guardPush(session.worktreePath, branch, project, allowSecrets)
        yield* git.push(session.worktreePath, branch, yield* pushEnv(remote))
        const after = yield* load(sessionId)
        lastSeen.set(sessionId, {
          branch,
          upstream: after.tracking.upstream,
          ahead: after.tracking.ahead,
        })
        const target = targetOf(remote, branch)
        if (target !== null) yield* sync.changed(target)
        yield* sessions
          .tell(session.id, {
            notice: `Pushed ${branch}.`,
            agent: `The human pushed ${branch} to origin: every commit on it so far is on the remote.`,
          })
          .pipe(Effect.ignore)
        return describe(after)
      })

      const create = Effect.fn("PullRequestService.create")(function* (
        sessionId: string,
        input: NewPullRequest,
        allowSecrets?: boolean,
      ) {
        const loaded = yield* load(sessionId)
        yield* requireIdle(loaded.session)
        return yield* openFrom(loaded, input, allowSecrets)
      })

      const openFrom = Effect.fn("PullRequestService.openFrom")(function* (
        { session, project, remote, branch: own, tracking }: Loaded,
        input: NewPullRequest,
        allowSecrets?: boolean,
      ) {
        if (remote === null) {
          return yield* new PullRequestUnavailable({
            reason:
              "This project's origin is not on GitHub or on a connected GitLab instance, so Humanity can't open a pull request for it.",
          })
        }
        if (remote.problem !== null) {
          return yield* new PullRequestUnavailable({ reason: remote.problem })
        }
        const branch = yield* requireBranch(own)
        if (branch === input.base) {
          return yield* new PullRequestUnavailable({
            reason: `The ${forgeTerms(remote.forge).noun} would merge ${branch} into itself. Pick another base branch, or work on another branch.`,
          })
        }
        const existing = Option.getOrNull(yield* find(remote, branch))
        if (existing !== null && (existing.state === "open" || existing.state === "draft")) {
          return yield* new PullRequestUnavailable({
            reason: `${branch} already has an open ${forgeTerms(remote.forge).noun}: ${existing.url}`,
          })
        }
        if (tracking.upstream === null || tracking.ahead > 0) {
          yield* guardPush(session.worktreePath, branch, project, allowSecrets)
          yield* git.push(session.worktreePath, branch, yield* pushEnv(remote))
        }
        const created = yield* forgeOf(remote).create({
          head: branch,
          base: input.base,
          title: input.title.trim(),
          body: input.body,
          draft: input.draft,
        })
        const target = targetOf(remote, branch)
        if (target !== null) yield* sync.opened(target, created)
        return created
      })

      const reachable = (remote: Remote | null) => {
        if (remote === null) {
          return Effect.fail(
            new PullRequestUnavailable({
              reason:
                "This project's origin is not on GitHub or on a connected GitLab instance, so Humanity can't change its pull requests.",
            }),
          )
        }
        if (remote.problem !== null) {
          return Effect.fail(new PullRequestUnavailable({ reason: remote.problem }))
        }
        return Effect.succeed(remote)
      }

      const current = (sessionId: string) =>
        Effect.gen(function* () {
          const { session, remote: found, branch: own } = yield* load(sessionId)
          const remote = yield* reachable(found)
          const branch = yield* requireBranch(own)
          const pullRequest = Option.getOrNull(yield* find(remote, branch))
          if (pullRequest === null) {
            return yield* new PullRequestUnavailable({
              reason: `${branch} has no ${forgeTerms(remote.forge).noun}.`,
            })
          }
          return { session, remote, pullRequest, target: targetOf(remote, branch) }
        })

      type Picked = Effect.Success<ReturnType<typeof current>>

      const picked = (sessionId: string, number: number | undefined) =>
        Effect.gen(function* () {
          if (number === undefined) return yield* current(sessionId)
          const { session, remote: found, branch } = yield* load(sessionId)
          const remote = yield* reachable(found)
          const pullRequest = yield* forgeOf(remote).pull(number)
          const own =
            branch === null || pullRequest.head !== branch
              ? null
              : Option.getOrNull(yield* find(remote, branch))
          const target = own?.number === number ? targetOf(remote, branch) : null
          return { session, remote, pullRequest, target } satisfies Picked
        })

      const notOpen = (pullRequest: PullRequest) => {
        const { noun } = forgeTerms(pullRequest.forge)
        return new PullRequestUnavailable({
          reason:
            pullRequest.state === "merged"
              ? `This ${noun} is already merged.`
              : `This ${noun} is closed. Reopen it first.`,
        })
      }

      const REVIEW_WHAT: Record<ReviewVerdict, string> = {
        comment: "Posted a review on",
        approve: "Approved",
        request_changes: "Requested changes on",
      }

      const openToMerge = (found: Picked, input: MergePullRequest) =>
        Effect.gen(function* () {
          const { remote, pullRequest } = found
          const { noun } = forgeTerms(remote.forge)
          if (pullRequest.state === "draft") {
            return yield* new PullRequestUnavailable({
              reason: `This ${noun} is a draft. Mark it ready for review before merging it.`,
            })
          }
          if (pullRequest.state !== "open") return yield* notOpen(pullRequest)
          if (input.headSha === "" || pullRequest.headSha !== input.headSha) {
            return yield* new PullRequestUnavailable({
              reason: `This ${noun} has new commits since you looked at it, so nothing was merged. Look at them, then merge again.`,
            })
          }
          const forge = forgeOf(remote)
          const refusal = forge.mergeRefusal(input.method)
          if (refusal !== null) return yield* new PullRequestUnavailable({ reason: refusal })
          return { ...found, forge }
        })

      const mergeWhenReady = Effect.fn("PullRequestService.mergeWhenReady")(function* (
        sessionId: string,
        input: MergePullRequest | null,
      ) {
        if (input === null) {
          const { remote, branch } = yield* load(sessionId)
          const held = targetOf(remote, branch)
          if (held !== null) yield* readyMerges.letGo(held)
          return
        }
        const { pullRequest, target, forge } = yield* openToMerge(yield* current(sessionId), input)
        if (target === null) return
        if (!(yield* forge.hasToken)) {
          return yield* new PullRequestUnavailable({
            reason: `Humanity needs a ${forge.site} token to merge. Connect one in Settings → Repositories.`,
          })
        }
        const comment = input.comment.trim()
        if (comment !== "") yield* forge.comment(pullRequest, comment)
        yield* readyMerges.hold(target, {
          sessionId,
          number: pullRequest.number,
          method: input.method,
          headSha: input.headSha,
        })
      })

      const mergePicked = (found: Picked, input: MergePullRequest) =>
        Effect.gen(function* () {
          const { pullRequest, target, forge } = yield* openToMerge(found, input)
          const comment = input.comment.trim()
          if (comment !== "") yield* forge.comment(pullRequest, comment)
          const merged = yield* forge.merge(pullRequest, input.method)
          if (target !== null) {
            yield* readyMerges.letGo(target)
            yield* sync.updated(target, merged)
          }
          return { merged, forge }
        })

      const merge = Effect.fn("PullRequestService.merge")(function* (
        sessionId: string,
        input: MergePullRequest,
      ) {
        const found = yield* current(sessionId)
        const { session } = found
        const { merged, forge } = yield* mergePicked(found, input)
        yield* sessions.tell(session.id, {
          notice: `Merged ${forge.symbol}${merged.number} into ${merged.base}, ${MERGED_HOW[input.method]}.`,
          agent: `The human merged ${forge.symbol}${merged.number} into ${merged.base}, ${MERGED_HOW[input.method]}. This branch's work is now on ${merged.base}; don't push more commits to this pull request.`,
        })
        return merged
      })

      const filesOf = (cwd: string, pullRequest: PullRequest) =>
        Effect.gen(function* () {
          const { noun } = forgeTerms(pullRequest.forge)
          let against: string | undefined
          for (const candidate of [`origin/${pullRequest.base}`, pullRequest.base]) {
            if (yield* git.hasCommit(cwd, candidate)) {
              against = candidate
              break
            }
          }
          if (against === undefined) {
            return yield* new PullRequestUnavailable({
              reason: `There is no branch named ${pullRequest.base} here, so the ${noun}'s files cannot be shown. Sync, then look again.`,
            })
          }
          if (!(yield* git.hasCommit(cwd, pullRequest.headSha))) {
            return yield* new PullRequestUnavailable({
              reason: `The ${noun}'s latest commit is not here yet. Sync, then look again.`,
            })
          }
          return yield* git.diffRange(cwd, against, pullRequest.headSha)
        })

      const pullRequestFiles = Effect.fn("PullRequestService.files")(function* (sessionId: string) {
        const { session, pullRequest } = yield* current(sessionId)
        return {
          number: pullRequest.number,
          base: pullRequest.base,
          headSha: pullRequest.headSha,
          files: yield* filesOf(session.worktreePath, pullRequest),
        }
      })

      const review = Effect.fn("PullRequestService.review")(function* (
        sessionId: string,
        input: PullRequestReview,
      ) {
        const found = yield* current(sessionId)
        const { session, pullRequest } = found
        const { forge, verdict, count } = yield* reviewPicked(found, input)
        const what = REVIEW_WHAT[verdict]
        yield* sessions.tell(session.id, {
          notice: `${what} ${forge.symbol}${pullRequest.number} with ${plural(count, "comment")}.`,
          agent: `The human ${what.toLowerCase()} ${forge.symbol}${pullRequest.number} with ${plural(count, "comment")}. pr_comments reads it.`,
        })
        return pullRequest
      })

      const reviewPicked = Effect.fn("PullRequestService.reviewPicked")(function* (
        { session, remote, pullRequest }: Picked,
        input: PullRequestReview,
      ) {
        const { noun } = forgeTerms(remote.forge)
        if (pullRequest.state === "merged" || pullRequest.state === "closed") {
          return yield* notOpen(pullRequest)
        }
        if (input.headSha === "" || pullRequest.headSha !== input.headSha) {
          return yield* new PullRequestUnavailable({
            reason: `This ${noun} has new commits since you looked at it, so nothing was posted. Look at its files again, then post.`,
          })
        }
        const verdict = input.verdict ?? "comment"
        if (verdict === "comment" && input.comments.length === 0 && input.body.trim() === "") {
          return yield* new PullRequestUnavailable({ reason: "There is nothing to post." })
        }
        if (verdict === "request_changes" && input.body.trim() === "") {
          return yield* new PullRequestUnavailable({
            reason: "Say what should change in the summary before requesting changes.",
          })
        }
        const refusal = forgeOf(remote).verdictRefusal(verdict)
        if (refusal !== null) return yield* new PullRequestUnavailable({ reason: refusal })
        const { placed, missing } = placeReviewComments(
          yield* filesOf(session.worktreePath, pullRequest),
          input.comments,
        )
        if (missing.length > 0) {
          const where = missing.map((comment) => `${comment.path}:${comment.line}`).join(", ")
          return yield* new PullRequestUnavailable({
            reason: `Nothing was posted: ${missing.length === 1 ? "a comment is" : `${missing.length} comments are`} on a line the ${noun} no longer changes (${where}). Move or delete ${missing.length === 1 ? "it" : "them"}, then post.`,
          })
        }
        const forge = forgeOf(remote)
        yield* forge.review(pullRequest, { body: input.body, comments: placed, verdict })
        return { forge, verdict, count: placed.length }
      })

      const reply = Effect.fn("PullRequestService.reply")(function* (
        sessionId: string,
        commentId: string,
        body: string,
      ) {
        const found = yield* current(sessionId)
        const { session, pullRequest } = found
        const { comment, forge } = yield* replyPicked(found, commentId, body)
        yield* sessions.tell(session.id, {
          notice: `Replied to ${comment.author} on ${forge.symbol}${pullRequest.number}.`,
          agent: `The human replied to ${comment.author}'s comment on ${forge.symbol}${pullRequest.number}. pr_comments reads it.`,
        })
      })

      const replyPicked = Effect.fn("PullRequestService.replyPicked")(function* (
        { remote, pullRequest }: Picked,
        commentId: string,
        body: string,
      ) {
        const { noun } = forgeTerms(remote.forge)
        if (body.trim() === "") {
          return yield* new PullRequestUnavailable({ reason: "There is nothing to post." })
        }
        const forge = forgeOf(remote)
        const comments = yield* forge.comments(pullRequest)
        const comment = comments.find((each) => each.id === commentId)
        if (comment === undefined) {
          return yield* new PullRequestUnavailable({
            reason: `That comment is no longer on this ${noun}.`,
          })
        }
        yield* forge.reply(pullRequest, comment, body)
        return { comment, forge }
      })

      const setOpen = Effect.fn("PullRequestService.setOpen")(function* (
        sessionId: string,
        open: boolean,
      ) {
        return yield* setOpenPicked(yield* current(sessionId), open)
      })

      const setOpenPicked = Effect.fn("PullRequestService.setOpenPicked")(function* (
        { remote, pullRequest, target }: Picked,
        open: boolean,
      ) {
        const { noun } = forgeTerms(remote.forge)
        if (pullRequest.state === "merged") return yield* notOpen(pullRequest)
        if (open && pullRequest.state !== "closed") {
          return yield* new PullRequestUnavailable({ reason: `This ${noun} is already open.` })
        }
        if (!open && pullRequest.state === "closed") {
          return yield* new PullRequestUnavailable({ reason: `This ${noun} is already closed.` })
        }
        const updated = yield* forgeOf(remote).setOpen(pullRequest, open)
        if (target !== null) yield* sync.updated(target, updated)
        return updated
      })

      const setDraft = Effect.fn("PullRequestService.setDraft")(function* (
        sessionId: string,
        draft: boolean,
      ) {
        return yield* setDraftPicked(yield* current(sessionId), draft)
      })

      const setDraftPicked = Effect.fn("PullRequestService.setDraftPicked")(function* (
        { remote, pullRequest, target }: Picked,
        draft: boolean,
      ) {
        if (pullRequest.state !== "open" && pullRequest.state !== "draft") {
          return yield* notOpen(pullRequest)
        }
        if ((pullRequest.state === "draft") === draft) return pullRequest
        const updated = yield* forgeOf(remote).setDraft(pullRequest, draft)
        if (target !== null) yield* sync.updated(target, updated)
        return updated
      })

      const withMerge = (target: ForgeTarget, feed: PullRequestFeed): PullRequestFeed => ({
        ...feed,
        mergeWhenReady: readyMerges.stateOf(target),
      })

      const watchedBy = (sessionId: string, feed: PullRequestFeed): PullRequestFeed => {
        const until = watches.stateOf(sessionId)
        return until === null ? feed : { ...feed, watchedUntil: until }
      }

      const stopWatching = (sessionId: string) =>
        Effect.andThen(sessions.get(sessionId), watches.stop(sessionId))

      const watch = (sessionId: string) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const { remote, branch } = yield* load(sessionId)
            const target = targetOf(remote, branch)
            if (target !== null) {
              return sync
                .watch(target)
                .pipe(Stream.map((feed) => watchedBy(sessionId, withMerge(target, feed))))
            }
            const feed: PullRequestFeed = { ...EMPTY_FEED, problem: remote?.problem ?? null }
            return Stream.make(feed)
          }),
        )

      const targetsFor = (project: Project) =>
        Effect.map(
          remoteOf(project).pipe(Effect.orElseSucceed(() => null)),
          (remote) => (branch: string | null) => targetOf(remote, branch),
        )
      const sessionTarget = (session: Session) =>
        isNoProject(session.projectId)
          ? Effect.succeed(null)
          : projects.get(session.projectId).pipe(
              Effect.flatMap(targetsFor),
              Effect.map((target) => target(threadBranch(session))),
              Effect.orElseSucceed(() => null),
            )
      const feedAt = (target: ForgeTarget | null) => {
        if (target === null) return undefined
        const feed = sync.peek(target)
        return feed === undefined ? undefined : withMerge(target, feed)
      }
      const cachedFeed = (session: Session) => Effect.map(sessionTarget(session), feedAt)

      // One lookup per refresh. Polling just the default branch never needs to run Git.
      const projectLookup = Effect.gen(function* () {
        const cache = yield* Cache.make({
          capacity: 512,
          lookup: (id: string) =>
            Effect.gen(function* () {
              const project = isNoProject(id)
                ? undefined
                : yield* projects.get(id).pipe(Effect.orElseSucceed(() => undefined))
              if (!project) return undefined
              return {
                main: project.defaultBranch,
                targets: yield* Effect.cached(targetsFor(project)),
              }
            }),
        })
        const target = (session: Session) =>
          Effect.gen(function* () {
            const info = yield* Cache.get(cache, session.projectId)
            return info ? (yield* info.targets)(threadBranch(session)) : null
          })
        return {
          defaultBranch: (session: Session) =>
            Effect.map(Cache.get(cache, session.projectId), (info) => info?.main ?? "main"),
          target,
          feed: (session: Session) =>
            Effect.map(target(session), (found) => {
              const feed = feedAt(found)
              return feed === undefined ? undefined : watchedBy(session.id, feed)
            }),
        } satisfies ProjectLookup
      })

      const openTarget = (session: Session) =>
        Effect.map(cachedFeed(session), (feed) => {
          const pullRequest = feed?.pullRequest
          return pullRequest?.state === "open" || pullRequest?.state === "draft"
            ? pullRequest.base
            : undefined
        })

      const diff = Effect.fn("PullRequestService.diff")(function* (
        sessionId: string,
        options: Omit<ThreadDiffOptions, "base">,
      ) {
        if (options.scope !== "branch") return yield* sessions.diff(sessionId, options)
        const base = yield* openTarget(yield* sessions.get(sessionId))
        return yield* sessions.diff(sessionId, { ...options, base })
      })

      const refresh = Effect.fn("PullRequestService.refresh")(function* (sessionId: string) {
        const { remote, branch } = yield* load(sessionId)
        const target = targetOf(remote, branch)
        if (target !== null) yield* sync.refresh(target)
      })

      const readSoon = (sessionId: string) =>
        Effect.gen(function* () {
          const { remote, branch } = yield* load(sessionId)
          const target = targetOf(remote, branch)
          if (target !== null) yield* sync.changed(target)
        })

      const fetched = new Map<string, Fetched>()
      const network = yield* Semaphore.make(1)

      const fetchOrigin = (project: Project, remote: Remote | null, force: boolean) =>
        network.withPermits(1)(
          Effect.gen(function* () {
            const last = fetched.get(project.localPath)
            if (!force && last !== undefined && Date.now() - last.ms < FETCH_FRESH_MS) return last
            const quiet = force ? {} : { GCM_INTERACTIVE: "never" }
            const env = { ...(yield* pushEnv(remote)), ...quiet }
            const error = yield* git.fetch(project.localPath, env).pipe(
              Effect.as(null),
              Effect.catch((failure) => Effect.succeed(gitProblem(failure))),
            )
            const entry: Fetched = { at: new Date().toISOString(), ms: Date.now(), error }
            fetched.set(project.localPath, entry)
            return entry
          }),
        )

      const syncTarget = (
        cwd: string,
        project: Project,
        branch: string | null,
        tracking: Tracking,
      ) =>
        Effect.gen(function* () {
          if (tracking.upstream !== null) {
            const resolves = (yield* git.revParse(cwd, tracking.upstream)) !== undefined
            return resolves
              ? {
                  target: tracking.upstream,
                  pushes: branch !== null && tracking.upstream === `origin/${branch}`,
                }
              : { target: null, pushes: false }
          }
          const fallback = `origin/${project.defaultBranch}`
          const resolves = (yield* git.revParse(cwd, fallback)) !== undefined
          return { target: resolves ? fallback : null, pushes: false }
        })

      const describeSync = (loaded: Loaded, hasRemote: boolean, entry: Fetched | undefined) =>
        Effect.gen(function* () {
          const { session, project, branch, tracking } = loaded
          const cwd = session.worktreePath
          const { target, pushes } = yield* syncTarget(cwd, project, branch, tracking)
          const counts =
            target === null
              ? { ahead: 0, behind: 0 }
              : yield* git.aheadBehind(
                  cwd,
                  branch === null ? "HEAD" : `refs/heads/${branch}`,
                  target,
                )
          return {
            branch,
            hasRemote,
            target,
            pushes,
            ahead: counts.ahead,
            behind: counts.behind,
            fetchedAt: entry?.at ?? null,
            fetchError: entry?.error ?? null,
          } satisfies SyncStatus
        })

      const syncStatus = Effect.fn("PullRequestService.syncStatus")(function* (
        sessionId: string,
        fetch: boolean,
      ) {
        const session = yield* sessions.get(sessionId)
        const project = yield* projects.get(session.projectId)
        const hasRemote = (yield* git.originUrl(project.localPath)) !== undefined
        const entry =
          hasRemote && fetch
            ? yield* fetchOrigin(project, yield* remoteOf(project), false)
            : fetched.get(project.localPath)
        return yield* describeSync(yield* load(sessionId), hasRemote, entry)
      })

      const unavailable = (reason: string) => Effect.fail(new SyncUnavailable({ reason }))

      const syncBranch = Effect.fn("PullRequestService.sync")(function* (
        sessionId: string,
        allowSecrets?: boolean,
      ) {
        const session = yield* sessions.get(sessionId)
        const project = yield* projects.get(session.projectId)
        const cwd = session.worktreePath
        const sharing = (yield* sessions.list(project.id)).filter(
          (each) => each.id !== session.id && each.worktreePath === cwd && each.status !== "ended",
        )
        const busy = isBusy(session) ? session : sharing.find(isBusy)
        if (busy !== undefined) {
          return yield* unavailable(
            busy.id === session.id
              ? "The agent is still working. Wait until it is idle, or interrupt it, before syncing."
              : `"${busy.title}" works in the same folder and is still running. Wait until it is idle, or interrupt it, before syncing.`,
          )
        }
        const branch = threadBranch(session)
        if (branch === null) {
          return yield* unavailable(
            "This thread started on a detached HEAD, so it has no branch to sync. Check out a branch first.",
          )
        }
        if ((yield* git.originUrl(project.localPath)) === undefined) {
          return yield* unavailable("This project has no origin remote to sync with.")
        }
        const remote = yield* remoteOf(project)
        const entry = yield* fetchOrigin(project, remote, true)
        if (entry.error !== null) {
          return yield* unavailable(`Could not fetch from origin: ${entry.error}`)
        }

        const loaded = yield* load(sessionId)
        if (loaded.status.branch !== branch) {
          return yield* unavailable(
            `This thread works on ${branch}, but the checkout is on ${loaded.status.branch ?? "a detached HEAD"} now. Check out ${branch} again to sync it.`,
          )
        }
        if (loaded.status.entries.some((each) => each.kind === "conflicted")) {
          return yield* unavailable(
            "This folder has unresolved merge conflicts. Resolve them, or ask the agent to, before syncing.",
          )
        }
        const before = yield* describeSync(loaded, true, entry)
        const target = before.target
        if (target === null) {
          return yield* unavailable(
            `${branch} has no upstream, and origin has no ${project.defaultBranch} to update it from.`,
          )
        }

        const head = (yield* git.revParse(cwd, "HEAD")) ?? "HEAD"
        let rebased = false
        if (before.behind > 0 && before.ahead === 0) {
          yield* git.fastForward(cwd, target).pipe(
            Effect.catchTag("GitCommandFailed", (failure) => {
              const paths = overwrittenPaths(failure.stderr)
              return unavailable(
                paths.length === 0
                  ? `Could not bring in ${target}: ${gitProblem(failure)}`
                  : `Nothing was changed: ${target} changes files that have uncommitted changes here (${listPaths(paths, 10)}). Commit them in Commit and push, then sync again.`,
              )
            }),
          )
        } else if (before.behind > 0) {
          const uncommitted = loaded.status.entries.filter((each) => each.kind !== "untracked")
          if (uncommitted.length > 0) {
            return yield* unavailable(
              `${branch} has ${commits(before.ahead)} of its own and ${target} has ${commits(before.behind)} it lacks, so its commits must be replayed on top, which needs a clean folder. Commit the ${files(uncommitted.length)} with changes in Commit and push, then sync again.`,
            )
          }
          const conflicts = yield* git
            .rebase(cwd, target)
            .pipe(
              Effect.catchTag("GitCommandFailed", (failure) =>
                unavailable(`Could not replay ${branch} onto ${target}: ${gitProblem(failure)}`),
              ),
            )
          if (conflicts.length > 0) {
            return yield* new SyncUnavailable({
              reason: `Nothing was changed: replaying ${branch}'s ${commits(before.ahead)} onto ${target} conflicts in ${listPaths(conflicts, 10)}. Ask the agent to rebase onto ${target} and resolve the conflicts, then sync again.`,
              conflicts: { branch, target, commits: before.ahead, files: conflicts },
            })
          }
          rebased = true
        }
        const pulled = before.behind
        const changed = pulled > 0 ? yield* git.changedFiles(cwd, head, "HEAD") : []

        let pushed = 0
        const integrated = yield* describeSync(yield* load(sessionId), true, entry)
        if (integrated.pushes && integrated.ahead > 0) {
          yield* guardPush(cwd, branch, project, allowSecrets)
          yield* git.push(cwd, branch, yield* pushEnv(remote))
          pushed = integrated.ahead
        }

        const after = yield* load(sessionId)
        lastSeen.set(sessionId, {
          branch,
          upstream: after.tracking.upstream,
          ahead: after.tracking.ahead,
        })
        if (pushed > 0) {
          const forgeTarget = targetOf(remote, branch)
          if (forgeTarget !== null) yield* sync.changed(forgeTarget)
        }

        if (pulled > 0) {
          const parts = [`${commits(pulled)} came in, changing ${files(changed.length)}`]
          if (rebased) parts.push(`${branch}'s ${commits(before.ahead)} were replayed on top`)
          if (pushed > 0) parts.push(`${commits(pushed)} pushed`)
          const notice = `Synced ${branch} with ${target}: ${parts.join("; ")}.`
          const agent = `[Humanity] The human synced ${branch} with ${target}: ${commits(pulled)} from the remote are now in ${cwd}${rebased ? `, and ${branch}'s own commits were rebased on top of them` : ""}. ${
            changed.length === 0
              ? "No file changed on disk."
              : `These files changed on disk: ${listPaths(changed, AGENT_FILE_LIST_LIMIT)}. What you read from them before is out of date: read them again before you rely on them or edit them.`
          }`
          yield* Effect.forEach(
            [session, ...sharing],
            (each) => sessions.tell(each.id, { notice, agent }),
            { discard: true },
          )
        } else if (pushed > 0) {
          yield* sessions.tell(session.id, {
            notice: `Pushed ${commits(pushed)} of ${branch} to ${target}.`,
            agent: `The human pushed ${commits(pushed)} of ${branch} to ${target}.`,
          })
        }

        return {
          status: yield* describeSync(after, true, entry),
          pulled,
          pushed,
          files: changed,
        } satisfies SyncResult
      })

      const pictures = new Map<string, string | null>()

      const picturesOf = (
        remote: Remote | null,
        upstream: string | null,
        listed: ReadonlyArray<LoggedCommit>,
        unpushed: ReadonlySet<string>,
      ) =>
        Effect.gen(function* () {
          const bySha = new Map<string, string>()
          if (remote === null) return bySha
          const forge = forgeOf(remote)
          const key = (email: string) => `${forge.pictureScope}\n${email.toLowerCase()}`
          if (remote.problem === null) {
            const found = yield* forge.findPictures({
              upstream,
              commits: listed,
              unpushed,
              known: (email) => pictures.has(key(email)),
            })
            for (const [sha, url] of found.bySha) bySha.set(sha, url)
            for (const [email, url] of found.byEmail) pictures.set(key(email), url)
          }
          for (const commit of listed) {
            if (bySha.has(commit.hash)) continue
            const url =
              pictures.get(key(commit.authorEmail)) ?? forge.fallbackPicture(commit.authorEmail)
            if (url !== null && url !== undefined) bySha.set(commit.hash, url)
          }
          return bySha
        })

      const lookingUp = new Set<string>()

      const blamePictures = (sessionId: string, authors: ReadonlyArray<PictureSample>) =>
        Effect.gen(function* () {
          const bySha = new Map<string, string>()
          const committed = authors.filter(
            (author) => author.sha !== UNCOMMITTED_SHA && author.email !== "",
          )
          if (committed.length === 0) return bySha
          const session = yield* sessions.get(sessionId)
          const remote = yield* remoteOf(yield* projects.get(session.projectId))
          if (remote === null) return bySha
          const forge = forgeOf(remote)
          const key = (email: string) => `${forge.pictureScope}\n${email.toLowerCase()}`
          const wanted = new Map<string, PictureSample>()
          for (const author of committed) {
            const known = key(author.email)
            if (!pictures.has(known) && !lookingUp.has(known)) wanted.set(known, author)
          }
          if (remote.problem === null && wanted.size > 0) {
            for (const known of wanted.keys()) lookingUp.add(known)
            const lookup = forge.picturesFor([...wanted.values()]).pipe(
              Effect.tap((found) =>
                Effect.sync(() => {
                  for (const [email, url] of found) pictures.set(key(email), url)
                }),
              ),
              Effect.ensuring(
                Effect.sync(() => {
                  for (const known of wanted.keys()) lookingUp.delete(known)
                }),
              ),
            )
            const fiber = yield* Effect.forkDetach(lookup)
            yield* Fiber.join(fiber).pipe(Effect.timeoutOption(BLAME_PICTURE_WAIT))
          }
          for (const author of committed) {
            const url = pictures.get(key(author.email)) ?? forge.fallbackPicture(author.email)
            if (url !== null && url !== undefined) bySha.set(author.sha, url)
          }
          return bySha
        }).pipe(Effect.orElseSucceed(() => new Map<string, string>()))

      const commitPage = (remote: Remote | null, hash: string) =>
        remote === null ? null : forgeOf(remote).commitPage(hash)

      const detail = (
        cwd: string,
        ref: string,
        remote: Remote | null,
        upstream: string | null,
        listed: ReadonlyArray<LoggedCommit>,
      ) =>
        Effect.gen(function* () {
          const all = listed.map((commit) => commit.hash)
          const unpushed = new Set(
            upstream === null
              ? all
              : yield* git
                  .commitsNotIn(cwd, ref, upstream, COMMIT_LIST_LIMIT + 1)
                  .pipe(Effect.catch(() => Effect.succeed(all))),
          )
          const avatars = yield* picturesOf(remote, upstream, listed, unpushed)
          return listed.map(({ authorEmail: _, ...commit }): CommitSummary => {
            const pushed = !unpushed.has(commit.hash)
            return {
              ...commit,
              pushed,
              url: pushed ? commitPage(remote, commit.hash) : null,
              avatarUrl: avatars.get(commit.hash) ?? null,
            }
          })
        })

      const commitsOf = Effect.fn("PullRequestService.commits")(function* (sessionId: string) {
        const { session, remote, tracking } = yield* load(sessionId)
        const listed = yield* sessions.commits(sessionId, yield* openTarget(session))
        const ref = listed.branch === "HEAD" ? "HEAD" : `refs/heads/${listed.branch}`
        return {
          branch: listed.branch,
          base: listed.base,
          more: listed.more,
          commits: yield* detail(
            session.worktreePath,
            ref,
            remote,
            tracking.upstream,
            listed.commits,
          ),
        } satisfies BranchCommits
      })

      const compare = Effect.fn("PullRequestService.compare")(function* (
        sessionId: string,
        base: string,
      ) {
        const { session, remote, tracking, branch: own } = yield* load(sessionId)
        const branch = yield* requireBranch(own)
        const cwd = session.worktreePath
        let against: string | undefined
        for (const candidate of [`origin/${base}`, base]) {
          if (yield* git.hasCommit(cwd, candidate)) {
            against = candidate
            break
          }
        }
        if (against === undefined) {
          return yield* new PullRequestUnavailable({
            reason: `There is no branch named ${base}, here or on origin. Pick another base branch.`,
          })
        }
        const ref = `refs/heads/${branch}`
        const [listed, files] = yield* Effect.all(
          [
            git.log(cwd, ref, { exclude: against, limit: COMMIT_LIST_LIMIT }),
            git.diffRange(cwd, against, ref),
          ],
          { concurrency: 2 },
        )
        return {
          base: against,
          commits: yield* detail(cwd, ref, remote, tracking.upstream, listed.commits),
          more: listed.more,
          files,
        } satisfies BranchComparison
      })

      const issues = Effect.fn("PullRequestService.issues")(function* (projectId: string) {
        const remote = yield* remoteOf(yield* projects.get(projectId))
        if (remote === null) {
          return {
            forge: null,
            issues: [],
            problem: "This project's origin is not on GitHub or on a connected GitLab instance.",
          } satisfies IssueList
        }
        if (remote.problem !== null) {
          return { forge: remote.forge, issues: [], problem: remote.problem } satisfies IssueList
        }
        return {
          forge: remote.forge,
          issues: yield* forgeOf(remote).issues("open"),
          problem: null,
        } satisfies IssueList
      })

      const issue = Effect.fn("PullRequestService.issue")(function* (
        projectId: string,
        number: number,
      ) {
        const remote = yield* reachable(yield* remoteOf(yield* projects.get(projectId)))
        return yield* forgeOf(remote).issue(number)
      })

      const home = Effect.fn("PullRequestService.home")(function* (projectId: string) {
        if (isNoProject(projectId)) return null
        const remote = yield* remoteOf(yield* projects.get(projectId))
        if (remote === null) return null
        return (
          remote.forge === "github"
            ? { forge: "github", host: GITHUB_HOST, repo: remote.fullName }
            : { forge: "gitlab", host: remote.host, repo: remote.fullPath }
        ) satisfies ForgeAddress
      })

      const forgeAt = ({ forge, host, repo }: ForgeAddress) =>
        Effect.gen(function* () {
          if (forge === "github" && sameHost(host, GITHUB_HOST)) {
            return forgeOf({ forge, fullName: repo })
          }
          const { host: connected } = yield* gitlab.credentials
          if (forge === "gitlab" && sameHost(host, connected)) {
            return forgeOf({ forge, host: connected, fullPath: repo })
          }
          return yield* new PullRequestUnavailable({ reason: `${host} is not connected.` })
        })

      const lookup = Effect.fn("PullRequestService.lookup")(function* (link: ForgeLookup) {
        const { forge, repo } = link.at
        const client = yield* forgeAt(link.at)
        if (link._tag === "repo") {
          const about = yield* client.about
          return {
            forge,
            kind: "repo",
            repo,
            number: null,
            title: about.description ?? "",
            url: about.url,
            state: null,
            author: null,
            ci: null,
            date: about.updatedAt,
          } satisfies ForgeCard
        }
        if (link.kind === "issue") {
          const { issue: found, isPull } = yield* client.item(link.number)
          if (!isPull) {
            return {
              forge,
              kind: "issue",
              repo,
              number: found.number,
              title: found.title,
              url: found.url,
              state: found.state,
              author: found.author,
              ci: null,
              date: found.updatedAt,
            } satisfies ForgeCard
          }
        }
        const pull = yield* client.pull(link.number)
        const settled = pull.state === "merged" || pull.state === "closed"
        const checks = settled
          ? []
          : yield* client.checks(pull).pipe(Effect.orElseSucceed(() => []))
        return {
          forge,
          kind: "pull",
          repo,
          number: pull.number,
          title: pull.title,
          url: pull.url,
          state: pull.state,
          author: pull.author,
          ci: ciStateOf(checks.map((check) => check.status)),
          date: pull.mergedAt ?? pull.createdAt,
        } satisfies ForgeCard
      })

      const checkLog = Effect.fn("PullRequestService.checkLog")(function* (
        sessionId: string,
        name: string,
      ) {
        const { remote, pullRequest } = yield* current(sessionId)
        const client = forgeOf(remote)
        const check = (yield* client.checks(pullRequest)).find((each) => each.name === name)
        if (check === undefined) {
          return yield* new PullRequestUnavailable({
            reason: `The check "${name}" is not on this ${client.noun} any more.`,
          })
        }
        const jobId = jobIdOf(remote.forge, check.url)
        if (jobId === undefined) {
          return yield* new PullRequestUnavailable({
            reason: `Humanity reads the logs of ${remote.forge === "github" ? "GitHub Actions" : "GitLab CI"} jobs only. Open this check on ${client.site} to read its log.`,
          })
        }
        const { lines, omitted } = tailOfLog(yield* client.jobLog(jobId))
        return { name: check.name, url: check.url, lines, omitted } satisfies CheckLog
      })

      const writeDescription = Effect.fn("PullRequestService.writeDescription")(function* (
        sessionId: string,
        base: string,
      ) {
        const comparison = yield* compare(sessionId, base)
        if (comparison.commits.length === 0 && comparison.files.length === 0) {
          return yield* new PullRequestUnavailable({
            reason: `This branch has nothing that ${base} does not have yet.`,
          })
        }
        const { remote } = yield* load(sessionId)
        const text = yield* sessions.writeText(
          sessionId,
          pullRequestPrompt({
            noun: remote === null ? "pull request" : forgeTerms(remote.forge).noun,
            base,
            commits: comparison.commits,
            files: comparison.files,
          }),
        )
        const written = parsePullRequestText(text)
        if (written.title === "") {
          return yield* new WritingUnavailable({ reason: "Claude Code wrote no title." })
        }
        return written
      })

      const forgeTools = yield* ForgeTools
      const reason = (error: unknown) =>
        typeof error === "object" && error !== null && "message" in error
          ? String((error as { readonly message: unknown }).message)
          : String(error)

      const freshFeed = (sessionId: string) =>
        Effect.gen(function* () {
          const since = yield* Clock.currentTimeMillis
          yield* refresh(sessionId).pipe(Effect.ignore)
          const fresh = yield* watch(sessionId).pipe(
            Stream.filter((feed) => feed.fetchedAt !== null && Date.parse(feed.fetchedAt) >= since),
            Stream.runHead,
            Effect.timeoutOption(FRESH_FEED_WAIT),
          )
          const found = Option.flatten(fresh)
          if (Option.isSome(found)) return found.value
          const known = yield* Stream.runHead(watch(sessionId)).pipe(
            Effect.timeoutOption(FRESH_FEED_WAIT),
          )
          return Option.getOrElse(Option.flatten(known), () => EMPTY_FEED)
        })

      const waitFor = (sessionId: string, until: WatchUntil, atMostMs: number) =>
        Effect.gen(function* () {
          const first = yield* freshFeed(sessionId)
          const checksSettled = makeChecksSettled(watchPace)
          const settled = (feed: PullRequestFeed) =>
            Effect.gen(function* () {
              const state = feed.pullRequest?.state
              if (state !== "open" && state !== "draft") return true
              switch (until) {
                case "checks": {
                  if (checksSettled(feed) !== undefined) return true
                  const reading = checksState(feed)
                  // Finished for now: read it again soon, in case more checks start.
                  if (reading === "failed" || reading === "passed") {
                    yield* readSoon(sessionId)
                  }
                  return false
                }
                case "comments":
                  return feed.comments.length > first.comments.length
                case "merged":
                  return false
              }
            })
          if (yield* settled(first)) return { feed: first, settled: true }
          const found = yield* watch(sessionId).pipe(
            Stream.filterEffect(settled),
            Stream.runHead,
            Effect.timeoutOption(atMostMs),
          )
          const ended = Option.flatten(found)
          return Option.isSome(ended)
            ? { feed: ended.value, settled: true }
            : { feed: yield* freshFeed(sessionId), settled: false }
        })

      const watchLater = (sessionId: string, until: PullRequestWatchUntil) =>
        Effect.gen(function* () {
          const { remote, branch } = yield* load(sessionId)
          const target = targetOf(remote, branch)
          const { pullRequest, comments, problem } = yield* freshFeed(sessionId)
          if (target === null || pullRequest === null) {
            return yield* new PullRequestUnavailable({
              reason: problem ?? "This thread's branch has no pull request yet.",
            })
          }
          if (pullRequest.state !== "open" && pullRequest.state !== "draft") {
            return yield* notOpen(pullRequest)
          }
          yield* watches.start(sessionId, target, {
            pullRequest,
            until,
            comments: comments.length,
          })
          return pullRequest
        })

      const agentRemote = (sessionId: string) =>
        Effect.gen(function* () {
          const loaded = yield* load(sessionId)
          const remote = yield* reachable(loaded.remote)
          return { ...loaded, remote, forge: forgeOf(remote) }
        })

      forgeTools.provide({
        feed: (sessionId) => freshFeed(sessionId).pipe(Effect.mapError(reason)),
        waitFor: (sessionId, until, atMostMs) =>
          waitFor(sessionId, until, atMostMs).pipe(Effect.mapError(reason)),
        watchLater: (sessionId, until) =>
          watchLater(sessionId, until).pipe(Effect.mapError(reason)),
        checkLog: (sessionId, name) => checkLog(sessionId, name).pipe(Effect.mapError(reason)),
        branch: (sessionId) =>
          Effect.gen(function* () {
            const { project, status, remote, branch } = yield* agentRemote(sessionId)
            return {
              forge: remote.forge,
              branch: yield* requireBranch(branch),
              defaultBranch: project.defaultBranch,
              uncommitted: branch === status.branch ? status.entries.length : 0,
              mergeMethod:
                effectiveSettingsOf(project).mergeMethod ??
                (remote.forge === "github" ? "squash" : "merge"),
            }
          }).pipe(Effect.mapError(reason)),
        unpushedSecrets: (sessionId) =>
          Effect.gen(function* () {
            const { session, project, branch } = yield* load(sessionId)
            return yield* scanUnpushed(
              git,
              session.worktreePath,
              yield* requireBranch(branch),
              effectiveSettingsOf(project).sensitivePaths,
            )
          }).pipe(Effect.mapError(reason)),
        create: (sessionId, input, allowSecrets) =>
          Effect.flatMap(load(sessionId), (loaded) => openFrom(loaded, input, allowSecrets)).pipe(
            Effect.mapError(reason),
          ),
        pulls: (sessionId, state) =>
          Effect.flatMap(agentRemote(sessionId), ({ forge }) => forge.pulls(state)).pipe(
            Effect.mapError(reason),
          ),
        pull: (sessionId, number) =>
          Effect.map(picked(sessionId, number), ({ pullRequest }) => pullRequest).pipe(
            Effect.mapError(reason),
          ),
        read: (sessionId, number) =>
          Effect.gen(function* () {
            const { remote, pullRequest } = yield* picked(sessionId, number)
            const forge = forgeOf(remote)
            const [checks, comments] = yield* Effect.all(
              [forge.checks(pullRequest), forge.comments(pullRequest)],
              { concurrency: 2 },
            )
            return { ...EMPTY_FEED, pullRequest, checks, comments }
          }).pipe(Effect.mapError(reason)),
        update: (sessionId, number, { open, draft, ...change }) =>
          Effect.gen(function* () {
            const found = yield* picked(sessionId, number)
            let pullRequest = found.pullRequest
            if (Object.keys(change).length > 0) {
              pullRequest = yield* forgeOf(found.remote).update(pullRequest, change)
              if (found.target !== null) yield* sync.updated(found.target, pullRequest)
            }
            if (open !== undefined) {
              pullRequest = yield* setOpenPicked({ ...found, pullRequest }, open)
            }
            if (draft !== undefined) {
              pullRequest = yield* setDraftPicked({ ...found, pullRequest }, draft)
            }
            return pullRequest
          }).pipe(Effect.mapError(reason)),
        comment: (sessionId, number, body, replyTo) =>
          Effect.gen(function* () {
            const found = yield* picked(sessionId, number)
            if (replyTo === undefined) {
              yield* forgeOf(found.remote).comment(found.pullRequest, body)
            } else {
              yield* replyPicked(found, replyTo, body)
            }
            if (found.target !== null) yield* sync.changed(found.target)
          }).pipe(Effect.mapError(reason)),
        review: (sessionId, number, input) =>
          Effect.gen(function* () {
            const found = yield* picked(sessionId, number)
            yield* reviewPicked(found, input)
            if (found.target !== null) yield* sync.changed(found.target)
          }).pipe(Effect.mapError(reason)),
        merge: (sessionId, number, input) =>
          Effect.gen(function* () {
            const { merged } = yield* mergePicked(yield* picked(sessionId, number), input)
            return merged
          }).pipe(Effect.mapError(reason)),
        rerun: (sessionId, number, names) =>
          Effect.gen(function* () {
            const { remote, pullRequest, target } = yield* picked(sessionId, number)
            const forge = forgeOf(remote)
            const checks = yield* forge.checks(pullRequest)
            const jobs = checks.flatMap((check) => {
              const job = names.includes(check.name) ? jobOf(remote.forge, check.url) : undefined
              return job === undefined ? [] : [job]
            })
            if (jobs.length === 0) {
              return yield* new PullRequestUnavailable({
                reason: `Humanity re-runs ${remote.forge === "github" ? "GitHub Actions" : "GitLab CI"} jobs only, and none of these checks is one.`,
              })
            }
            yield* forge.rerun(jobs)
            if (target !== null) yield* sync.changed(target)
          }).pipe(Effect.mapError(reason)),
        issues: (sessionId, state) =>
          Effect.flatMap(agentRemote(sessionId), ({ forge }) => forge.issues(state)).pipe(
            Effect.mapError(reason),
          ),
        issue: (sessionId, number) =>
          Effect.flatMap(agentRemote(sessionId), ({ forge }) => forge.issue(number)).pipe(
            Effect.mapError(reason),
          ),
        createIssue: (sessionId, input) =>
          Effect.flatMap(agentRemote(sessionId), ({ forge }) => forge.createIssue(input)).pipe(
            Effect.mapError(reason),
          ),
        commentOnIssue: (sessionId, number, body) =>
          Effect.flatMap(agentRemote(sessionId), ({ forge }) =>
            forge.commentOnIssue(number, body),
          ).pipe(Effect.mapError(reason)),
        setIssueOpen: (sessionId, number, open) =>
          Effect.flatMap(agentRemote(sessionId), ({ forge }) =>
            forge.setIssueOpen(number, open),
          ).pipe(Effect.mapError(reason)),
      })

      return PullRequestService.of({
        projectLookup,
        targetsFor,
        feedAt,
        target: sessionTarget,
        cachedFeed,
        subscribeFeeds: sync.subscribeFeeds,
        writeDescription,
        issues,
        issue,
        home,
        lookup,
        checkLog,
        publication,
        commits: commitsOf,
        diff,
        blamePictures,
        compare,
        push,
        create,
        merge,
        mergeWhenReady,
        files: pullRequestFiles,
        review,
        reply,
        setOpen,
        setDraft,
        watch,
        refresh,
        stopWatching,
        syncStatus,
        sync: syncBranch,
      })
    }),
  )
}
