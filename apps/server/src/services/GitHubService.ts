import type { PlacedComment } from "./reviewPlacement.ts"
import {
  type CheckStatus,
  type ForgeIssue,
  type ForgeIssueDetail,
  type GitHubConnection,
  GitHubNotAuthenticated,
  GitHubRateLimited,
  type GitHubRepo,
  GitHubRequestFailed,
  type GitHubUser,
  type MergeMethod,
  type PullRequest,
  type PullRequestCheck,
  type PullRequestComment,
  type ReviewVerdict,
} from "@humanity/contracts"
import { Clock, Context, Effect, flow, Layer, Option, Redacted, Schema, Stream } from "effect"
import {
  HttpClient,
  type HttpClientError,
  HttpClientRequest,
  type HttpClientResponse,
} from "effect/http"
import {
  type ForgePage,
  forgeScope,
  makeForgeGate,
  quotaFromHeaders,
  retryAfter,
} from "./ForgeGate.ts"
import { GitHubToken } from "./GitHubToken.ts"

export const GITHUB_API = "https://api.github.com"

export type GitHubError = GitHubNotAuthenticated | GitHubRateLimited | GitHubRequestFailed

const UserJson = Schema.Struct({
  login: Schema.String,
  name: Schema.NullOr(Schema.String),
  avatar_url: Schema.String,
})

const RepoJson = Schema.Struct({
  full_name: Schema.String,
  name: Schema.String,
  owner: Schema.Struct({ login: Schema.String }),
  description: Schema.NullOr(Schema.String),
  private: Schema.Boolean,
  default_branch: Schema.String,
  clone_url: Schema.String,
  html_url: Schema.String,
  updated_at: Schema.String,
})

const ErrorJson = Schema.Struct({ message: Schema.optional(Schema.String) })

const PullJson = Schema.Struct({
  node_id: Schema.optional(Schema.String),
  number: Schema.Int,
  title: Schema.String,
  body: Schema.NullOr(Schema.String),
  html_url: Schema.String,
  state: Schema.String,
  draft: Schema.optional(Schema.Boolean),
  merged_at: Schema.NullOr(Schema.String),
  base: Schema.Struct({ ref: Schema.String }),
  head: Schema.Struct({ ref: Schema.String, sha: Schema.String }),
  user: Schema.NullOr(Schema.Struct({ login: Schema.String })),
  created_at: Schema.String,
})

const GraphQLJson = Schema.Struct({
  errors: Schema.optional(Schema.NullOr(Schema.Array(Schema.Struct({ message: Schema.String })))),
})

const AuthorJson = Schema.NullOr(Schema.Struct({ login: Schema.String, avatar_url: Schema.String }))

const CommitJson = Schema.Struct({
  sha: Schema.String,
  commit: Schema.Struct({
    author: Schema.NullOr(Schema.Struct({ email: Schema.optional(Schema.NullOr(Schema.String)) })),
  }),
  author: AuthorJson,
})

export interface CommitAuthor {
  readonly sha: string
  readonly email: string | null
  readonly avatarUrl: string | null
}

const CheckRunsJson = Schema.Struct({
  check_runs: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      status: Schema.String,
      conclusion: Schema.NullOr(Schema.String),
      html_url: Schema.NullOr(Schema.String),
      details_url: Schema.optional(Schema.NullOr(Schema.String)),
      started_at: Schema.NullOr(Schema.String),
      completed_at: Schema.NullOr(Schema.String),
      output: Schema.optional(
        Schema.Struct({ title: Schema.optional(Schema.NullOr(Schema.String)) }),
      ),
    }),
  ),
})

const CombinedStatusJson = Schema.Struct({
  statuses: Schema.Array(
    Schema.Struct({
      context: Schema.String,
      state: Schema.String,
      description: Schema.NullOr(Schema.String),
      target_url: Schema.NullOr(Schema.String),
      created_at: Schema.String,
      updated_at: Schema.String,
    }),
  ),
})

const IssueCommentJson = Schema.Struct({
  id: Schema.Number,
  user: AuthorJson,
  body: Schema.optional(Schema.NullOr(Schema.String)),
  created_at: Schema.String,
  html_url: Schema.String,
})

const IssueJson = Schema.Struct({
  number: Schema.Int,
  title: Schema.String,
  html_url: Schema.String,
  state: Schema.String,
  user: AuthorJson,
  body: Schema.optional(Schema.NullOr(Schema.String)),
  labels: Schema.optional(Schema.Array(Schema.Struct({ name: Schema.optional(Schema.String) }))),
  comments: Schema.optional(Schema.Number),
  updated_at: Schema.String,
  pull_request: Schema.optional(Schema.Unknown),
})

const toIssue = (issue: typeof IssueJson.Type): ForgeIssue => ({
  forge: "github",
  number: issue.number,
  title: issue.title,
  url: issue.html_url,
  state: issue.state === "closed" ? "closed" : "open",
  author: authorOf(issue.user).author,
  labels: (issue.labels ?? []).flatMap((label) => (label.name === undefined ? [] : [label.name])),
  commentCount: issue.comments ?? 0,
  updatedAt: issue.updated_at,
})

const ReviewCommentJson = Schema.Struct({
  id: Schema.Number,
  user: AuthorJson,
  body: Schema.String,
  created_at: Schema.String,
  html_url: Schema.String,
  path: Schema.String,
  line: Schema.optional(Schema.NullOr(Schema.Int)),
  original_line: Schema.optional(Schema.NullOr(Schema.Int)),
})

const ReviewJson = Schema.Struct({
  id: Schema.Number,
  user: AuthorJson,
  body: Schema.optional(Schema.NullOr(Schema.String)),
  state: Schema.String,
  submitted_at: Schema.optional(Schema.NullOr(Schema.String)),
  html_url: Schema.String,
})

const toPullRequest = (pull: typeof PullJson.Type): PullRequest => ({
  forge: "github",
  number: pull.number,
  title: pull.title,
  body: pull.body ?? "",
  url: pull.html_url,
  state:
    pull.merged_at !== null
      ? "merged"
      : pull.state === "closed"
        ? "closed"
        : pull.draft === true
          ? "draft"
          : "open",
  base: pull.base.ref,
  head: pull.head.ref,
  headSha: pull.head.sha,
  author: pull.user?.login ?? "ghost",
  createdAt: pull.created_at,
  mergedAt: pull.merged_at,
})

const MergeStateJson = Schema.Struct({
  mergeable_state: Schema.optional(Schema.NullOr(Schema.String)),
})

export const githubCheckRunStatus = (status: string, conclusion: string | null): CheckStatus => {
  if (status !== "completed") return status === "in_progress" ? "running" : "queued"
  switch (conclusion) {
    case "success":
      return "success"
    case "failure":
    case "timed_out":
    case "action_required":
    case "startup_failure":
      return "failure"
    case "cancelled":
      return "cancelled"
    case "skipped":
      return "skipped"
    default:
      return "neutral"
  }
}

export const githubCommitStatus = (state: string): CheckStatus =>
  state === "success"
    ? "success"
    : state === "pending"
      ? "running"
      : state === "failure" || state === "error"
        ? "failure"
        : "neutral"

const authorOf = (user: typeof AuthorJson.Type) => ({
  author: user?.login ?? "ghost",
  avatarUrl: user?.avatar_url ?? null,
})

const MAX_PULL_ITEMS = 500

export interface NewGitHubPull {
  readonly head: string
  readonly base: string
  readonly title: string
  readonly body: string
  readonly draft: boolean
}

export type ListedState = "open" | "closed" | "all"

export interface PullRequestChange {
  readonly title?: string
  readonly body?: string
  readonly base?: string
}

export interface NewIssue {
  readonly title: string
  readonly body: string
  readonly labels: ReadonlyArray<string>
}

export const GITHUB_GRAPHQL = `${GITHUB_API}/graphql`

const CONVERT_TO_DRAFT = `mutation($id: ID!) {
  convertPullRequestToDraft(input: { pullRequestId: $id }) { clientMutationId }
}`

const MARK_READY = `mutation($id: ID!) {
  markPullRequestReadyForReview(input: { pullRequestId: $id }) { clientMutationId }
}`

const toRepo = (repo: typeof RepoJson.Type): GitHubRepo => ({
  fullName: repo.full_name,
  name: repo.name,
  owner: repo.owner.login,
  description: repo.description,
  private: repo.private,
  defaultBranch: repo.default_branch,
  cloneUrl: repo.clone_url,
  htmlUrl: repo.html_url,
  updatedAt: repo.updated_at,
})

export const nextPageUrl = (link: string | undefined): string | undefined => {
  if (link === undefined) return undefined
  for (const part of link.split(",")) {
    const match = /<([^>]+)>\s*;\s*rel="?next"?/.exec(part)
    if (match?.[1] !== undefined) return match[1]
  }
  return undefined
}

const MAX_REPOS = 1000

const GITHUB_REVIEW_EVENT: Record<ReviewVerdict, string> = {
  comment: "COMMENT",
  approve: "APPROVE",
  request_changes: "REQUEST_CHANGES",
}

export class GitHubService extends Context.Service<
  GitHubService,
  {
    readonly whoami: Effect.Effect<GitHubUser, GitHubError>
    readonly connection: (options: { readonly refresh: boolean }) => Effect.Effect<GitHubConnection>
    readonly saveToken: (token: string) => Effect.Effect<GitHubConnection, GitHubError>
    readonly removeToken: Effect.Effect<GitHubConnection>
    readonly repos: Stream.Stream<GitHubRepo, GitHubError>
    readonly listRepos: Effect.Effect<ReadonlyArray<GitHubRepo>, GitHubError>
    readonly getRepo: (fullName: string) => Effect.Effect<GitHubRepo, GitHubError>
    readonly token: Effect.Effect<Option.Option<Redacted.Redacted<string>>>
    readonly findPullRequest: (
      fullName: string,
      branch: string,
    ) => Effect.Effect<Option.Option<PullRequest>, GitHubError>
    readonly createPullRequest: (
      fullName: string,
      pull: NewGitHubPull,
    ) => Effect.Effect<PullRequest, GitHubError>
    readonly getPullRequest: (
      fullName: string,
      number: number,
    ) => Effect.Effect<PullRequest, GitHubError>
    readonly listPullRequests: (
      fullName: string,
      state: ListedState,
    ) => Effect.Effect<ReadonlyArray<PullRequest>, GitHubError>
    readonly updatePullRequest: (
      fullName: string,
      number: number,
      change: PullRequestChange,
    ) => Effect.Effect<PullRequest, GitHubError>
    readonly mergeState: (fullName: string, number: number) => Effect.Effect<string, GitHubError>
    readonly mergePullRequest: (
      fullName: string,
      number: number,
      merge: { readonly method: MergeMethod; readonly sha: string },
    ) => Effect.Effect<PullRequest, GitHubError>
    readonly commentOnPullRequest: (
      fullName: string,
      number: number,
      body: string,
    ) => Effect.Effect<void, GitHubError>
    readonly reviewPullRequest: (
      fullName: string,
      number: number,
      review: {
        readonly commitId: string
        readonly body: string
        readonly comments: ReadonlyArray<PlacedComment>
        readonly verdict: ReviewVerdict
      },
    ) => Effect.Effect<void, GitHubError>
    readonly replyToReviewComment: (
      fullName: string,
      number: number,
      commentId: number,
      body: string,
    ) => Effect.Effect<void, GitHubError>
    readonly setPullRequestOpen: (
      fullName: string,
      number: number,
      open: boolean,
    ) => Effect.Effect<PullRequest, GitHubError>
    readonly setPullRequestDraft: (
      fullName: string,
      number: number,
      draft: boolean,
    ) => Effect.Effect<PullRequest, GitHubError>
    readonly checks: (
      fullName: string,
      sha: string,
    ) => Effect.Effect<ReadonlyArray<PullRequestCheck>, GitHubError>
    readonly comments: (
      fullName: string,
      number: number,
    ) => Effect.Effect<ReadonlyArray<PullRequestComment>, GitHubError>
    readonly commitAuthors: (
      fullName: string,
      branch: string,
      count: number,
    ) => Effect.Effect<ReadonlyArray<CommitAuthor>, GitHubError>
    readonly commitAuthor: (
      fullName: string,
      sha: string,
    ) => Effect.Effect<CommitAuthor, GitHubError>
    readonly issues: (
      fullName: string,
      state?: ListedState,
    ) => Effect.Effect<ReadonlyArray<ForgeIssue>, GitHubError>
    readonly createIssue: (
      fullName: string,
      issue: NewIssue,
    ) => Effect.Effect<ForgeIssue, GitHubError>
    readonly setIssueOpen: (
      fullName: string,
      number: number,
      open: boolean,
    ) => Effect.Effect<ForgeIssue, GitHubError>
    readonly issue: (
      fullName: string,
      number: number,
    ) => Effect.Effect<ForgeIssueDetail, GitHubError>
    readonly item: (
      fullName: string,
      number: number,
    ) => Effect.Effect<{ readonly issue: ForgeIssue; readonly isPull: boolean }, GitHubError>
    readonly jobLog: (fullName: string, jobId: string) => Effect.Effect<string, GitHubError>
    readonly rerunJob: (fullName: string, jobId: string) => Effect.Effect<void, GitHubError>
    readonly rerunFailedJobs: (fullName: string, runId: string) => Effect.Effect<void, GitHubError>
  }
>()("humanity/GitHubService") {
  static readonly layer = Layer.effect(
    GitHubService,
    Effect.gen(function* () {
      const tokens = yield* GitHubToken
      const http = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(
          flow(
            HttpClientRequest.acceptJson,
            HttpClientRequest.setHeader("X-GitHub-Api-Version", "2022-11-28"),
            HttpClientRequest.setHeader("User-Agent", "humanity"),
          ),
        ),
      )

      const requireToken = Effect.flatMap(tokens.get, (token) =>
        Option.match(token, {
          onNone: () => Effect.fail(new GitHubNotAuthenticated({ reason: "no_token" })),
          onSome: Effect.succeed,
        }),
      )

      const gate = yield* makeForgeGate
      const scopeOf = (token: Option.Option<Redacted.Redacted<string>>) =>
        forgeScope("github.com", token)

      const errorMessage = (response: HttpClientResponse.HttpClientResponse) =>
        response.json.pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(ErrorJson)),
          Effect.map((json) => json.message ?? ""),
          Effect.catch(() => Effect.succeed("")),
        )

      const checkStatus = (response: HttpClientResponse.HttpClientResponse, scope: string) =>
        Effect.gen(function* () {
          if ((response.status >= 200 && response.status < 300) || response.status === 304) {
            yield* gate.answered(scope)
            return response
          }
          if (response.status === 401) {
            return yield* new GitHubNotAuthenticated({ reason: "rejected" })
          }
          const body = yield* errorMessage(response)
          if (
            response.status === 429 ||
            (response.status === 403 &&
              (response.headers["x-ratelimit-remaining"] === "0" ||
                response.headers["retry-after"] !== undefined ||
                /secondary rate limit|abuse detection/i.test(body)))
          ) {
            const now = yield* Clock.currentTimeMillis
            const reset = Number(response.headers["x-ratelimit-reset"]) * 1000
            const resumeAt =
              retryAfter(response.headers["retry-after"], now) ??
              (response.headers["x-ratelimit-remaining"] === "0" && Number.isFinite(reset)
                ? reset
                : undefined)
            yield* gate.limited(scope, resumeAt)
            return yield* new GitHubRateLimited({
              resetAt: resumeAt === undefined ? null : new Date(resumeAt).toISOString(),
            })
          }
          return yield* new GitHubRequestFailed({
            status: response.status,
            detail: body || `request to ${response.request.url} failed`,
          })
        })

      const transportError = (error: HttpClientError.HttpClientError) =>
        new GitHubRequestFailed({ status: 0, detail: error.message })

      const authorization = (token: Option.Option<Redacted.Redacted<string>>) =>
        Option.match(token, {
          onNone: (): Record<string, string> => ({}),
          onSome: (value) => ({ authorization: `Bearer ${Redacted.value(value)}` }),
        })

      const send = (
        request: HttpClientRequest.HttpClientRequest,
        token: Option.Option<Redacted.Redacted<string>>,
      ) =>
        Effect.gen(function* () {
          const scope = scopeOf(token)
          const resumeAt = yield* gate.pausedUntil(scope)
          if (resumeAt !== null) {
            return yield* new GitHubRateLimited({ resetAt: new Date(resumeAt).toISOString() })
          }
          const response = yield* gate.withPermit(
            http.execute(request).pipe(Effect.mapError(transportError)),
          )
          yield* gate.observe(scope, quotaFromHeaders(response.headers, "x-ratelimit-"))
          return yield* checkStatus(response, scope)
        })

      const absolute = (url: string) => (url.startsWith("http") ? url : `${GITHUB_API}${url}`)

      const get = (url: string, token: Option.Option<Redacted.Redacted<string>>) =>
        send(HttpClientRequest.get(absolute(url), { headers: authorization(token) }), token)

      const read = (
        url: string,
        token: Option.Option<Redacted.Redacted<string>>,
      ): Effect.Effect<ForgePage, GitHubError> =>
        Effect.gen(function* () {
          const key = `${scopeOf(token)}\
${absolute(url)}`
          const known = gate.recall(key)
          const response = yield* send(
            HttpClientRequest.get(absolute(url), {
              headers: {
                ...authorization(token),
                ...(known === undefined ? {} : { "if-none-match": known.etag }),
              },
            }),
            token,
          )
          if (response.status === 304 && known !== undefined) {
            return { status: 200, headers: { link: known.link }, json: Effect.succeed(known.json) }
          }
          const json = yield* response.json.pipe(
            Effect.mapError(
              (error) =>
                new GitHubRequestFailed({
                  status: response.status,
                  detail: `unexpected response: ${String(error)}`,
                }),
            ),
          )
          const etag = response.headers["etag"]
          const link = response.headers["link"]
          if (etag === undefined) gate.forget(key)
          else gate.remember(key, { etag, json, link })
          return { status: response.status, headers: { link }, json: Effect.succeed(json) }
        })

      const write = (
        method: "POST" | "PUT" | "PATCH",
        path: string,
        body: unknown,
        token: Redacted.Redacted<string>,
      ) =>
        send(
          HttpClientRequest.make(method)(absolute(path), {
            headers: authorization(Option.some(token)),
          }).pipe(HttpClientRequest.bodyJsonUnsafe(body)),
          Option.some(token),
        )

      const post = (path: string, body: unknown, token: Redacted.Redacted<string>) =>
        write("POST", path, body, token)

      const decode =
        <S extends Schema.Constraint>(schema: S) =>
        (response: Pick<ForgePage, "status" | "json">) =>
          response.json.pipe(
            Effect.flatMap(Schema.decodeUnknownEffect(schema as never)),
            Effect.map((value) => value as S["Type"]),
            Effect.mapError(
              (error) =>
                new GitHubRequestFailed({
                  status: response.status,
                  detail: `unexpected response: ${String(error)}`,
                }),
            ),
          )

      const whoamiWith = (token: Redacted.Redacted<string>) =>
        get("/user", Option.some(token)).pipe(
          Effect.flatMap(decode(UserJson)),
          Effect.map((user): GitHubUser => ({
            login: user.login,
            name: user.name,
            avatarUrl: user.avatar_url,
          })),
        )

      const whoami = Effect.flatMap(requireToken, whoamiWith)

      const connection = (options: { readonly refresh: boolean }) =>
        Effect.gen(function* () {
          if (options.refresh) yield* tokens.invalidate
          const { token, source, cliInstalled } = yield* tokens.resolve
          if (Option.isNone(token)) {
            return { source, cliInstalled, user: null, problem: null } satisfies GitHubConnection
          }
          return yield* whoamiWith(token.value).pipe(
            Effect.map((user): GitHubConnection => ({ source, cliInstalled, user, problem: null })),
            Effect.catch((error) =>
              Effect.succeed<GitHubConnection>({
                source,
                cliInstalled,
                user: null,
                problem: error.message,
              }),
            ),
          )
        })

      const saveToken = (token: string) =>
        Effect.gen(function* () {
          const candidate = Redacted.make(token)
          yield* whoamiWith(candidate)
          yield* tokens.save(candidate)
          return yield* connection({ refresh: false })
        })

      const removeToken = Effect.andThen(tokens.clear, connection({ refresh: false }))

      const repos = Stream.unwrap(
        Effect.map(requireToken, (token) =>
          Stream.paginate(
            "/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member",
            (url: string) =>
              Effect.gen(function* () {
                const response = yield* get(url, Option.some(token))
                const page = yield* decode(Schema.Array(RepoJson))(response)
                const next = nextPageUrl(response.headers["link"])
                return [page.map(toRepo), Option.fromNullishOr(next)] as const
              }),
          ),
        ),
      )

      const listRepos = repos.pipe(Stream.take(MAX_REPOS), Stream.runCollect)

      const getRepo = (fullName: string) =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const repo = yield* get(`/repos/${fullName}`, token).pipe(
            Effect.flatMap(decode(RepoJson)),
          )
          return toRepo(repo)
        })

      const all = <S extends Schema.Constraint>(
        first: string,
        schema: S,
        token: Option.Option<Redacted.Redacted<string>>,
      ) =>
        Stream.paginate(first, (url: string) =>
          Effect.gen(function* () {
            const response = yield* read(url, token)
            const page = yield* decode(Schema.Array(schema))(response)
            const next = nextPageUrl(response.headers["link"])
            return [page as ReadonlyArray<S["Type"]>, Option.fromNullishOr(next)] as const
          }),
        ).pipe(Stream.take(MAX_PULL_ITEMS), Stream.runCollect)

      const findPullRequest = (fullName: string, branch: string) =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const owner = fullName.split("/")[0] ?? ""
          const head = encodeURIComponent(`${owner}:${branch}`)
          const pulls = yield* read(
            `/repos/${fullName}/pulls?head=${head}&state=all&sort=updated&direction=desc&per_page=20`,
            token,
          ).pipe(Effect.flatMap(decode(Schema.Array(PullJson))))
          const chosen = pulls.find((pull) => pull.state === "open") ?? pulls[0]
          return Option.map(Option.fromNullishOr(chosen), toPullRequest)
        })

      const createPullRequest = (fullName: string, pull: NewGitHubPull) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          const created = yield* post(`/repos/${fullName}/pulls`, pull, token).pipe(
            Effect.flatMap(decode(PullJson)),
          )
          return toPullRequest(created)
        })

      const getPullRequest = (fullName: string, number: number) =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const found = yield* get(`/repos/${fullName}/pulls/${number}`, token).pipe(
            Effect.flatMap(decode(PullJson)),
          )
          return toPullRequest(found)
        })

      const listPullRequests = (fullName: string, state: ListedState) =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const pulls = yield* read(
            `/repos/${fullName}/pulls?state=${state}&sort=updated&direction=desc&per_page=50`,
            token,
          ).pipe(Effect.flatMap(decode(Schema.Array(PullJson))))
          return pulls.map(toPullRequest)
        })

      const updatePullRequest = (fullName: string, number: number, change: PullRequestChange) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          const updated = yield* write(
            "PATCH",
            `/repos/${fullName}/pulls/${number}`,
            change,
            token,
          ).pipe(Effect.flatMap(decode(PullJson)))
          return toPullRequest(updated)
        })

      const mergeState = (fullName: string, number: number) =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const found = yield* get(`/repos/${fullName}/pulls/${number}`, token).pipe(
            Effect.flatMap(decode(MergeStateJson)),
          )
          return found.mergeable_state ?? "unknown"
        })

      const mergePullRequest = (
        fullName: string,
        number: number,
        merge: { readonly method: MergeMethod; readonly sha: string },
      ) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          yield* write(
            "PUT",
            `/repos/${fullName}/pulls/${number}/merge`,
            { merge_method: merge.method, sha: merge.sha },
            token,
          )
          return yield* getPullRequest(fullName, number)
        })

      const commentOnPullRequest = (fullName: string, number: number, body: string) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          yield* post(`/repos/${fullName}/issues/${number}/comments`, { body }, token)
        })

      const reviewPullRequest = (
        fullName: string,
        number: number,
        review: {
          readonly commitId: string
          readonly body: string
          readonly comments: ReadonlyArray<PlacedComment>
          readonly verdict: ReviewVerdict
        },
      ) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          yield* post(
            `/repos/${fullName}/pulls/${number}/reviews`,
            {
              commit_id: review.commitId,
              event: GITHUB_REVIEW_EVENT[review.verdict],
              ...(review.body.trim() === "" ? {} : { body: review.body.trim() }),
              comments: review.comments.map((comment) => ({
                path: comment.side === "old" ? comment.previousPath : comment.path,
                line: comment.line,
                side: comment.side === "old" ? "LEFT" : "RIGHT",
                body: comment.body,
              })),
            },
            token,
          )
        })

      const replyToReviewComment = (
        fullName: string,
        number: number,
        commentId: number,
        body: string,
      ) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          yield* post(
            `/repos/${fullName}/pulls/${number}/comments/${commentId}/replies`,
            { body: body.trim() },
            token,
          )
        })

      const setPullRequestOpen = (fullName: string, number: number, open: boolean) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          const updated = yield* write(
            "PATCH",
            `/repos/${fullName}/pulls/${number}`,
            { state: open ? "open" : "closed" },
            token,
          ).pipe(Effect.flatMap(decode(PullJson)))
          return toPullRequest(updated)
        })

      const setPullRequestDraft = (fullName: string, number: number, draft: boolean) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          const current = yield* get(`/repos/${fullName}/pulls/${number}`, Option.some(token)).pipe(
            Effect.flatMap(decode(PullJson)),
          )
          if (current.node_id === undefined) {
            return yield* new GitHubRequestFailed({
              status: 200,
              detail: "GitHub did not say which pull request to change.",
            })
          }
          const response = yield* post(
            GITHUB_GRAPHQL,
            { query: draft ? CONVERT_TO_DRAFT : MARK_READY, variables: { id: current.node_id } },
            token,
          ).pipe(Effect.flatMap(decode(GraphQLJson)))
          const problem = response.errors?.[0]?.message
          if (problem !== undefined) {
            return yield* new GitHubRequestFailed({ status: 200, detail: problem })
          }
          return yield* getPullRequest(fullName, number)
        })

      const checks = (fullName: string, sha: string) =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const [runs, combined] = yield* Effect.all(
            [
              read(`/repos/${fullName}/commits/${sha}/check-runs?per_page=100`, token).pipe(
                Effect.flatMap(decode(CheckRunsJson)),
              ),
              read(`/repos/${fullName}/commits/${sha}/status?per_page=100`, token).pipe(
                Effect.flatMap(decode(CombinedStatusJson)),
              ),
            ],
            { concurrency: 2 },
          )
          const fromRuns = runs.check_runs.map((run): PullRequestCheck => ({
            name: run.name,
            status: githubCheckRunStatus(run.status, run.conclusion),
            description: run.output?.title ?? null,
            url: run.html_url ?? run.details_url ?? null,
            startedAt: run.started_at,
            finishedAt: run.completed_at,
          }))
          const fromStatuses = combined.statuses.map((status): PullRequestCheck => ({
            name: status.context,
            status: githubCommitStatus(status.state),
            description: status.description,
            url: status.target_url,
            startedAt: status.created_at,
            finishedAt: status.state === "pending" ? null : status.updated_at,
          }))
          return [...fromRuns, ...fromStatuses]
        })

      const commitAuthors = (fullName: string, branch: string, count: number) =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const perPage = Math.max(1, Math.min(100, count))
          const commits = yield* read(
            `/repos/${fullName}/commits?sha=${encodeURIComponent(branch)}&per_page=${perPage}`,
            token,
          ).pipe(Effect.flatMap(decode(Schema.Array(CommitJson))))
          return commits.map((commit): CommitAuthor => ({
            sha: commit.sha,
            email: commit.commit.author?.email ?? null,
            avatarUrl: commit.author?.avatar_url ?? null,
          }))
        })

      const commitAuthor = (fullName: string, sha: string) =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const commit = yield* read(
            `/repos/${fullName}/commits/${encodeURIComponent(sha)}`,
            token,
          ).pipe(Effect.flatMap(decode(CommitJson)))
          return {
            sha: commit.sha,
            email: commit.commit.author?.email ?? null,
            avatarUrl: commit.author?.avatar_url ?? null,
          } satisfies CommitAuthor
        })

      const comments = (fullName: string, number: number) =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const base = `/repos/${fullName}`
          const [conversation, inline, reviews] = yield* Effect.all(
            [
              all(`${base}/issues/${number}/comments?per_page=100`, IssueCommentJson, token),
              all(`${base}/pulls/${number}/comments?per_page=100`, ReviewCommentJson, token),
              all(`${base}/pulls/${number}/reviews?per_page=100`, ReviewJson, token),
            ],
            { concurrency: 3 },
          )
          const result: Array<PullRequestComment> = [
            ...conversation.map((comment): PullRequestComment => ({
              id: `issue-${comment.id}`,
              kind: "comment",
              ...authorOf(comment.user),
              body: comment.body ?? "",
              createdAt: comment.created_at,
              url: comment.html_url,
              path: null,
              line: null,
              reviewState: null,
            })),
            ...inline.map((comment): PullRequestComment => ({
              id: `inline-${comment.id}`,
              kind: "inline",
              ...authorOf(comment.user),
              body: comment.body,
              createdAt: comment.created_at,
              url: comment.html_url,
              path: comment.path,
              line: comment.line ?? comment.original_line ?? null,
              reviewState: null,
            })),
            ...reviews
              .filter((review) => review.state !== "PENDING")
              .filter((review) => (review.body ?? "") !== "" || review.state !== "COMMENTED")
              .map((review): PullRequestComment => ({
                id: `review-${review.id}`,
                kind: "review",
                ...authorOf(review.user),
                body: review.body ?? "",
                createdAt: review.submitted_at ?? "",
                url: review.html_url,
                path: null,
                line: null,
                reviewState: review.state.toLowerCase(),
              })),
          ]
          return result.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        })

      const issues = (fullName: string, state: ListedState = "open") =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const listed = yield* read(
            `/repos/${fullName}/issues?state=${state}&sort=updated&per_page=100`,
            token,
          ).pipe(Effect.flatMap(decode(Schema.Array(IssueJson))))
          return listed.filter((issue) => issue.pull_request === undefined).map(toIssue)
        })

      const issue = (fullName: string, number: number) =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const [found, comments] = yield* Effect.all(
            [
              read(`/repos/${fullName}/issues/${number}`, token).pipe(
                Effect.flatMap(decode(IssueJson)),
              ),
              all(
                `/repos/${fullName}/issues/${number}/comments?per_page=100`,
                IssueCommentJson,
                token,
              ),
            ],
            { concurrency: 2 },
          )
          return {
            issue: toIssue(found),
            body: found.body ?? "",
            comments: comments.map((comment) => ({
              author: authorOf(comment.user).author,
              body: comment.body ?? "",
              createdAt: comment.created_at,
            })),
          } satisfies ForgeIssueDetail
        })

      const item = (fullName: string, number: number) =>
        Effect.gen(function* () {
          const token = yield* tokens.get
          const found = yield* read(`/repos/${fullName}/issues/${number}`, token).pipe(
            Effect.flatMap(decode(IssueJson)),
          )
          return { issue: toIssue(found), isPull: found.pull_request !== undefined }
        })

      const createIssue = (fullName: string, wanted: NewIssue) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          const created = yield* post(`/repos/${fullName}/issues`, wanted, token).pipe(
            Effect.flatMap(decode(IssueJson)),
          )
          return toIssue(created)
        })

      const setIssueOpen = (fullName: string, number: number, open: boolean) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          const updated = yield* write(
            "PATCH",
            `/repos/${fullName}/issues/${number}`,
            { state: open ? "open" : "closed" },
            token,
          ).pipe(Effect.flatMap(decode(IssueJson)))
          return toIssue(updated)
        })

      const rerun = (path: string) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          yield* post(path, {}, token)
        })

      const rerunJob = (fullName: string, jobId: string) =>
        rerun(`/repos/${fullName}/actions/jobs/${encodeURIComponent(jobId)}/rerun`)

      const rerunFailedJobs = (fullName: string, runId: string) =>
        rerun(`/repos/${fullName}/actions/runs/${encodeURIComponent(runId)}/rerun-failed-jobs`)

      const jobLog = (fullName: string, jobId: string) =>
        Effect.gen(function* () {
          const token = yield* requireToken
          const response = yield* get(
            `/repos/${fullName}/actions/jobs/${encodeURIComponent(jobId)}/logs`,
            Option.some(token),
          )
          return yield* response.text.pipe(
            Effect.mapError(
              (error) =>
                new GitHubRequestFailed({
                  status: response.status,
                  detail: `the log could not be read: ${String(error)}`,
                }),
            ),
          )
        })

      return GitHubService.of({
        whoami,
        connection,
        saveToken,
        removeToken,
        repos,
        listRepos,
        getRepo,
        token: tokens.get,
        findPullRequest,
        createPullRequest,
        getPullRequest,
        listPullRequests,
        updatePullRequest,
        mergeState,
        mergePullRequest,
        commentOnPullRequest,
        reviewPullRequest,
        replyToReviewComment,
        setPullRequestOpen,
        setPullRequestDraft,
        checks,
        comments,
        commitAuthors,
        commitAuthor,
        issues,
        issue,
        item,
        createIssue,
        setIssueOpen,
        jobLog,
        rerunJob,
        rerunFailedJobs,
      })
    }),
  )
}
