import { assert, describe, expect, it } from "@effect/vitest"
import type { PullRequest } from "@humanity/contracts"
import { Effect, Layer, Option, Ref } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import {
  GITHUB_API,
  githubCheckRunStatus,
  githubCommitStatus,
  GitHubService,
} from "../src/services/GitHubService.ts"
import { GitHubToken } from "../src/services/GitHubToken.ts"
import {
  draftTitle,
  gitlabApi,
  gitlabJobStatus,
  GitLabService,
} from "../src/services/GitLabService.ts"
import { GitLabToken } from "../src/services/GitLabToken.ts"

interface Reply {
  readonly status?: number
  readonly body: unknown
}

interface Recorded {
  readonly method: string
  readonly url: string
  readonly auth: string | undefined
  readonly body: unknown
}

const fakeApi = (routes: Record<string, Reply>) =>
  Effect.gen(function* () {
    const requests = yield* Ref.make<ReadonlyArray<Recorded>>([])
    const client = HttpClient.make((request) =>
      Effect.gen(function* () {
        const text = request.body._tag === "Uint8Array" ? request.body.text : undefined
        yield* Ref.update(requests, (all) => [
          ...all,
          {
            method: request.method,
            url: request.url,
            auth: request.headers["authorization"],
            body: text === undefined ? undefined : JSON.parse(text),
          },
        ])
        const reply = routes[`${request.method} ${request.url}`] ?? {
          status: 404,
          body: { message: "Not Found" },
        }
        return HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify(reply.body), {
            status: reply.status ?? 200,
            headers: { "content-type": "application/json" },
          }),
        )
      }),
    )
    return { client, requests }
  })

const github = (client: HttpClient.HttpClient, token: string | undefined) =>
  GitHubService.layer.pipe(
    Layer.provide(GitHubToken.layerTest(token)),
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
  )

const gitlab = (client: HttpClient.HttpClient, token: string | undefined) =>
  GitLabService.layer.pipe(
    Layer.provide(GitLabToken.layerTest(token)),
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
  )

const pull = (extra: Record<string, unknown> = {}) => ({
  number: 7,
  title: "Add login",
  body: null,
  html_url: "https://github.com/acme/app/pull/7",
  state: "open",
  draft: false,
  merged_at: null,
  base: { ref: "main" },
  head: { ref: "feat/login", sha: "abc123" },
  user: { login: "octocat" },
  created_at: "2026-11-10T10:00:00Z",
  ...extra,
})

const user = { login: "octocat", avatar_url: "https://x/o.png" }
const REPO = `${GITHUB_API}/repos/acme/app`

const placed = (
  side: "new" | "old",
  line: number,
  oldLine: number | undefined,
  newLine: number | undefined,
) => ({
  path: "src/login.ts",
  previousPath: "src/auth.ts",
  side,
  line,
  oldLine,
  newLine,
  body: "Why here?",
})

describe("CI status mapping", () => {
  it("reads a GitHub check run's status and conclusion", () => {
    expect(githubCheckRunStatus("queued", null)).toBe("queued")
    expect(githubCheckRunStatus("in_progress", null)).toBe("running")
    expect(githubCheckRunStatus("completed", "success")).toBe("success")
    expect(githubCheckRunStatus("completed", "timed_out")).toBe("failure")
    expect(githubCheckRunStatus("completed", "cancelled")).toBe("cancelled")
    expect(githubCheckRunStatus("completed", "skipped")).toBe("skipped")
    expect(githubCheckRunStatus("completed", "neutral")).toBe("neutral")
  })

  it("reads a GitHub commit status", () => {
    expect(githubCommitStatus("pending")).toBe("running")
    expect(githubCommitStatus("error")).toBe("failure")
    expect(githubCommitStatus("success")).toBe("success")
  })

  it("reads a GitLab job, where a job allowed to fail never fails the checks", () => {
    expect(gitlabJobStatus("failed", false)).toBe("failure")
    expect(gitlabJobStatus("failed", true)).toBe("neutral")
    expect(gitlabJobStatus("pending", false)).toBe("queued")
    expect(gitlabJobStatus("canceled", false)).toBe("cancelled")
    expect(gitlabJobStatus("manual", false)).toBe("neutral")
  })
})

describe("GitHub pull requests", () => {
  it.effect("finds a branch's open pull request before its older closed ones", () =>
    Effect.gen(function* () {
      const { client, requests } = yield* fakeApi({
        [`GET ${REPO}/pulls?head=acme%3Afeat%2Flogin&state=all&sort=updated&direction=desc&per_page=20`]:
          {
            body: [
              pull({ number: 3, state: "closed", merged_at: "2026-11-01T00:00:00Z" }),
              pull({ draft: true }),
            ],
          },
      })
      const found = yield* GitHubService.use((service) =>
        service.findPullRequest("acme/app", "feat/login"),
      ).pipe(Effect.provide(github(client, "tok")))
      assert.isTrue(Option.isSome(found))
      const value = Option.getOrThrow(found)
      assert.strictEqual(value.number, 7)
      assert.strictEqual(value.state, "draft")
      assert.strictEqual(value.headSha, "abc123")
      assert.strictEqual((yield* Ref.get(requests))[0]?.auth, "Bearer tok")
    }),
  )

  it.effect("tells merged from closed, and finds nothing for a branch without one", () =>
    Effect.gen(function* () {
      const { client } = yield* fakeApi({
        [`GET ${REPO}/pulls?head=acme%3Adone&state=all&sort=updated&direction=desc&per_page=20`]: {
          body: [pull({ state: "closed", merged_at: "2026-11-01T00:00:00Z" })],
        },
        [`GET ${REPO}/pulls?head=acme%3Anew&state=all&sort=updated&direction=desc&per_page=20`]: {
          body: [],
        },
      })
      const [done, fresh] = yield* GitHubService.use((service) =>
        Effect.all([
          service.findPullRequest("acme/app", "done"),
          service.findPullRequest("acme/app", "new"),
        ]),
      ).pipe(Effect.provide(github(client, "tok")))
      assert.strictEqual(Option.getOrThrow(done).state, "merged")
      assert.isTrue(Option.isNone(fresh))
    }),
  )

  it.effect("opens a pull request with the token, and needs one to do it", () =>
    Effect.gen(function* () {
      const { client, requests } = yield* fakeApi({
        [`POST ${REPO}/pulls`]: { status: 201, body: pull({ body: "Why and how" }) },
      })
      const input = {
        head: "feat/login",
        base: "main",
        title: "Add login",
        body: "Why and how",
        draft: false,
      }
      const created = yield* GitHubService.use((service) =>
        service.createPullRequest("acme/app", input),
      ).pipe(Effect.provide(github(client, "tok")))
      assert.strictEqual(created.url, "https://github.com/acme/app/pull/7")
      assert.strictEqual(created.body, "Why and how")
      const [request] = yield* Ref.get(requests)
      assert.deepStrictEqual(request?.body, input)
      assert.strictEqual(request?.auth, "Bearer tok")

      const error = yield* GitHubService.use((service) =>
        Effect.flip(service.createPullRequest("acme/app", input)),
      ).pipe(Effect.provide(github(client, undefined)))
      assert.strictEqual(error._tag, "GitHubNotAuthenticated")
    }),
  )

  it.effect("merges at the commit the human saw, by the method they picked", () =>
    Effect.gen(function* () {
      const { client, requests } = yield* fakeApi({
        [`PUT ${REPO}/pulls/7/merge`]: { body: { merged: true, sha: "m1", message: "Merged" } },
        [`GET ${REPO}/pulls/7`]: {
          body: pull({ state: "closed", merged_at: "2026-11-19T10:00:00Z" }),
        },
      })
      const merged = yield* GitHubService.use((service) =>
        service.mergePullRequest("acme/app", 7, { method: "squash", sha: "abc123" }),
      ).pipe(Effect.provide(github(client, "tok")))
      assert.strictEqual(merged.state, "merged")
      const [put] = yield* Ref.get(requests)
      assert.deepStrictEqual(put?.body, { merge_method: "squash", sha: "abc123" })
      assert.strictEqual(put?.auth, "Bearer tok")

      const error = yield* GitHubService.use((service) =>
        Effect.flip(service.mergePullRequest("acme/app", 7, { method: "merge", sha: "abc123" })),
      ).pipe(Effect.provide(github(client, undefined)))
      assert.strictEqual(error._tag, "GitHubNotAuthenticated")
    }),
  )

  it.effect("reports why GitHub refused a merge", () =>
    Effect.gen(function* () {
      const { client } = yield* fakeApi({
        [`PUT ${REPO}/pulls/7/merge`]: {
          status: 405,
          body: { message: "Merge commits are not allowed on this repository." },
        },
      })
      const error = yield* GitHubService.use((service) =>
        Effect.flip(service.mergePullRequest("acme/app", 7, { method: "merge", sha: "abc123" })),
      ).pipe(Effect.provide(github(client, "tok")))
      assert.strictEqual(error._tag, "GitHubRequestFailed")
      assert.include(error.message, "Merge commits are not allowed")
    }),
  )

  it.effect("posts a review of line comments at the commit the human saw", () =>
    Effect.gen(function* () {
      const { client, requests } = yield* fakeApi({
        [`POST ${REPO}/pulls/7/reviews`]: { body: { id: 9 } },
      })
      yield* GitHubService.use((service) =>
        service.reviewPullRequest("acme/app", 7, {
          commitId: "abc123",
          body: " Looks close ",
          comments: [placed("new", 12, undefined, 12), placed("old", 4, 4, undefined)],
          verdict: "comment",
        }),
      ).pipe(Effect.provide(github(client, "tok")))
      assert.deepStrictEqual(
        (yield* Ref.get(requests)).map((request) => request.body),
        [
          {
            commit_id: "abc123",
            event: "COMMENT",
            body: "Looks close",
            comments: [
              { path: "src/login.ts", line: 12, side: "RIGHT", body: "Why here?" },
              { path: "src/auth.ts", line: 4, side: "LEFT", body: "Why here?" },
            ],
          },
        ],
      )
    }),
  )

  it.effect("approves or requests changes, and replies in an inline comment's thread", () =>
    Effect.gen(function* () {
      const { client, requests } = yield* fakeApi({
        [`POST ${REPO}/pulls/7/reviews`]: { body: { id: 9 } },
        [`POST ${REPO}/pulls/7/comments/41/replies`]: { status: 201, body: { id: 42 } },
      })
      yield* GitHubService.use((service) =>
        Effect.all([
          service.reviewPullRequest("acme/app", 7, {
            commitId: "abc123",
            body: "",
            comments: [],
            verdict: "approve",
          }),
          service.reviewPullRequest("acme/app", 7, {
            commitId: "abc123",
            body: "Split the parser first.",
            comments: [],
            verdict: "request_changes",
          }),
          service.replyToReviewComment("acme/app", 7, 41, " Done in the next commit. "),
        ]),
      ).pipe(Effect.provide(github(client, "tok")))
      assert.deepStrictEqual(
        (yield* Ref.get(requests)).map((request) => request.body),
        [
          { commit_id: "abc123", event: "APPROVE", comments: [] },
          {
            commit_id: "abc123",
            event: "REQUEST_CHANGES",
            body: "Split the parser first.",
            comments: [],
          },
          { body: "Done in the next commit." },
        ],
      )
    }),
  )

  it.effect("comments on, closes and reopens a pull request", () =>
    Effect.gen(function* () {
      const { client, requests } = yield* fakeApi({
        [`POST ${REPO}/issues/7/comments`]: { status: 201, body: { id: 1 } },
        [`PATCH ${REPO}/pulls/7`]: { body: pull({ state: "closed" }) },
      })
      const closed = yield* GitHubService.use((service) =>
        Effect.andThen(
          service.commentOnPullRequest("acme/app", 7, "Shipping it"),
          service.setPullRequestOpen("acme/app", 7, false),
        ),
      ).pipe(Effect.provide(github(client, "tok")))
      assert.strictEqual(closed.state, "closed")
      assert.deepStrictEqual(
        (yield* Ref.get(requests)).map((request) => [request.method, request.body]),
        [
          ["POST", { body: "Shipping it" }],
          ["PATCH", { state: "closed" }],
        ],
      )
    }),
  )

  it.effect("turns a pull request into a draft through GraphQL, and reports its errors", () =>
    Effect.gen(function* () {
      const { client, requests } = yield* fakeApi({
        [`GET ${REPO}/pulls/7`]: { body: pull({ node_id: "PR_node", draft: true }) },
        [`POST ${GITHUB_API}/graphql`]: { body: { data: {} } },
      })
      const drafted = yield* GitHubService.use((service) =>
        service.setPullRequestDraft("acme/app", 7, true),
      ).pipe(Effect.provide(github(client, "tok")))
      assert.strictEqual(drafted.state, "draft")
      const graphql = (yield* Ref.get(requests)).find((request) => request.method === "POST")
      const body = graphql?.body as { query: string; variables: unknown }
      assert.include(body.query, "convertPullRequestToDraft")
      assert.deepStrictEqual(body.variables, { id: "PR_node" })

      const refused = yield* fakeApi({
        [`GET ${REPO}/pulls/7`]: { body: pull({ node_id: "PR_node" }) },
        [`POST ${GITHUB_API}/graphql`]: {
          body: { data: null, errors: [{ message: "Resource not accessible by integration" }] },
        },
      })
      const error = yield* GitHubService.use((service) =>
        Effect.flip(service.setPullRequestDraft("acme/app", 7, false)),
      ).pipe(Effect.provide(github(refused.client, "tok")))
      assert.include(error.message, "Resource not accessible")
      const ready = (yield* Ref.get(refused.requests)).find((request) => request.method === "POST")
      assert.include((ready?.body as { query: string }).query, "markPullRequestReadyForReview")
    }),
  )

  it.effect("lists check runs and commit statuses of the head commit", () =>
    Effect.gen(function* () {
      const { client } = yield* fakeApi({
        [`GET ${REPO}/commits/abc123/check-runs?per_page=100`]: {
          body: {
            check_runs: [
              {
                name: "test",
                status: "completed",
                conclusion: "failure",
                html_url: "https://github.com/acme/app/runs/1",
                started_at: "2026-11-10T10:00:00Z",
                completed_at: "2026-11-10T10:05:00Z",
                output: { title: "2 tests failed" },
              },
            ],
          },
        },
        [`GET ${REPO}/commits/abc123/status?per_page=100`]: {
          body: {
            statuses: [
              {
                context: "deploy/preview",
                state: "pending",
                description: "Building",
                target_url: null,
                created_at: "2026-11-10T10:00:00Z",
                updated_at: "2026-11-10T10:01:00Z",
              },
            ],
          },
        },
      })
      const checks = yield* GitHubService.use((service) =>
        service.checks("acme/app", "abc123"),
      ).pipe(Effect.provide(github(client, "tok")))
      assert.deepStrictEqual(
        checks.map((check) => [check.name, check.status, check.description, check.finishedAt]),
        [
          ["test", "failure", "2 tests failed", "2026-11-10T10:05:00Z"],
          ["deploy/preview", "running", "Building", null],
        ],
      )
    }),
  )

  it.effect("gathers conversation, review and inline comments, oldest first", () =>
    Effect.gen(function* () {
      const { client } = yield* fakeApi({
        [`GET ${REPO}/issues/7/comments?per_page=100`]: {
          body: [
            {
              id: 1,
              user,
              body: "Looks good overall",
              created_at: "2026-11-10T12:00:00Z",
              html_url: "https://github.com/acme/app/pull/7#issuecomment-1",
            },
          ],
        },
        [`GET ${REPO}/pulls/7/comments?per_page=100`]: {
          body: [
            {
              id: 2,
              user,
              body: "Rename this",
              created_at: "2026-11-10T11:00:00Z",
              html_url: "https://github.com/acme/app/pull/7#discussion_r2",
              path: "src/login.ts",
              line: 12,
            },
          ],
        },
        [`GET ${REPO}/pulls/7/reviews?per_page=100`]: {
          body: [
            {
              id: 3,
              user,
              body: "",
              state: "COMMENTED",
              submitted_at: "2026-11-10T11:00:00Z",
              html_url: "https://github.com/acme/app/pull/7#pullrequestreview-3",
            },
            {
              id: 4,
              user,
              body: "",
              state: "APPROVED",
              submitted_at: "2026-11-10T13:00:00Z",
              html_url: "https://github.com/acme/app/pull/7#pullrequestreview-4",
            },
          ],
        },
      })
      const comments = yield* GitHubService.use((service) => service.comments("acme/app", 7)).pipe(
        Effect.provide(github(client, "tok")),
      )
      assert.deepStrictEqual(
        comments.map((comment) => [comment.kind, comment.path, comment.line, comment.reviewState]),
        [
          ["inline", "src/login.ts", 12, null],
          ["comment", null, null, null],
          ["review", null, null, "approved"],
        ],
      )
    }),
  )
})

const GITLAB = `${gitlabApi("gitlab.com")}/projects/acme%2Fapp`

const mergeRequest = (extra: Record<string, unknown> = {}) => ({
  iid: 5,
  title: "Add login",
  description: "Why",
  web_url: "https://gitlab.com/acme/app/-/merge_requests/5",
  state: "opened",
  draft: false,
  target_branch: "main",
  source_branch: "feat/login",
  sha: "def456",
  author: { username: "tanuki" },
  created_at: "2026-11-10T10:00:00Z",
  ...extra,
})

const OPENED: PullRequest = {
  forge: "gitlab",
  number: 5,
  title: "Add login",
  body: "Why",
  url: "https://gitlab.com/acme/app/-/merge_requests/5",
  state: "open",
  base: "main",
  head: "feat/login",
  headSha: "def456",
  author: "tanuki",
  createdAt: "2026-11-10T10:00:00Z",
  mergedAt: null,
}

describe("GitLab merge requests", () => {
  it.effect("finds a branch's open merge request", () =>
    Effect.gen(function* () {
      const { client } = yield* fakeApi({
        [`GET ${GITLAB}/merge_requests?source_branch=feat%2Flogin&state=all&order_by=updated_at&sort=desc&per_page=20`]:
          { body: [mergeRequest({ iid: 2, state: "merged" }), mergeRequest()] },
      })
      const found = yield* GitLabService.use((service) =>
        service.findMergeRequest("acme/app", "feat/login"),
      ).pipe(Effect.provide(gitlab(client, "glpat")))
      const value = Option.getOrThrow(found)
      assert.strictEqual(value.number, 5)
      assert.strictEqual(value.forge, "gitlab")
      assert.strictEqual(value.state, "open")
    }),
  )

  it.effect("opens a draft merge request by its title", () =>
    Effect.gen(function* () {
      const { client, requests } = yield* fakeApi({
        [`POST ${GITLAB}/merge_requests`]: {
          status: 201,
          body: mergeRequest({ title: "Draft: Add login", draft: true }),
        },
      })
      const created = yield* GitLabService.use((service) =>
        service.createMergeRequest("acme/app", {
          sourceBranch: "feat/login",
          targetBranch: "main",
          title: "Add login",
          description: "Why",
          draft: true,
        }),
      ).pipe(Effect.provide(gitlab(client, "glpat")))
      assert.strictEqual(created.state, "draft")
      const [request] = yield* Ref.get(requests)
      assert.deepStrictEqual(request?.body, {
        source_branch: "feat/login",
        target_branch: "main",
        title: "Draft: Add login",
        description: "Why",
      })
    }),
  )

  it.effect("merges at the commit the human saw, squashed or not", () =>
    Effect.gen(function* () {
      const { client, requests } = yield* fakeApi({
        [`PUT ${GITLAB}/merge_requests/5/merge`]: { body: mergeRequest({ state: "merged" }) },
        [`POST ${GITLAB}/merge_requests/5/notes`]: { status: 201, body: { id: 3 } },
      })
      const merged = yield* GitLabService.use((service) =>
        Effect.andThen(
          service.commentOnMergeRequest("acme/app", 5, "Shipping it"),
          service.mergeMergeRequest("acme/app", 5, { squash: true, sha: "def456" }),
        ),
      ).pipe(Effect.provide(gitlab(client, "glpat")))
      assert.strictEqual(merged.state, "merged")
      assert.deepStrictEqual(
        (yield* Ref.get(requests)).map((request) => [request.method, request.body]),
        [
          ["POST", { body: "Shipping it" }],
          ["PUT", { squash: true, sha: "def456" }],
        ],
      )
    }),
  )

  it.effect("posts each line comment as a discussion on the merge request's diff", () =>
    Effect.gen(function* () {
      const { client, requests } = yield* fakeApi({
        [`GET ${GITLAB}/merge_requests/5`]: {
          body: mergeRequest({
            diff_refs: { base_sha: "b1", start_sha: "s1", head_sha: "def456" },
          }),
        },
        [`POST ${GITLAB}/merge_requests/5/discussions`]: { status: 201, body: { id: "d" } },
        [`POST ${GITLAB}/merge_requests/5/notes`]: { status: 201, body: { id: 3 } },
      })
      yield* GitLabService.use((service) =>
        service.reviewMergeRequest("acme/app", 5, {
          body: "Overall fine",
          comments: [placed("new", 12, 10, 12), placed("old", 4, 4, undefined)],
          verdict: "comment",
          sha: "def456",
        }),
      ).pipe(Effect.provide(gitlab(client, "glpat")))
      const position = {
        position_type: "text",
        base_sha: "b1",
        start_sha: "s1",
        head_sha: "def456",
      }
      assert.deepStrictEqual(
        (yield* Ref.get(requests)).map((request) => [request.method, request.body]),
        [
          ["GET", undefined],
          [
            "POST",
            {
              body: "Why here?",
              position: {
                ...position,
                old_path: "src/auth.ts",
                new_path: "src/login.ts",
                old_line: 10,
                new_line: 12,
              },
            },
          ],
          [
            "POST",
            {
              body: "Why here?",
              position: {
                ...position,
                old_path: "src/auth.ts",
                new_path: "src/login.ts",
                old_line: 4,
              },
            },
          ],
          ["POST", { body: "Overall fine" }],
        ],
      )
    }),
  )

  it.effect("closes, reopens, and drafts a merge request by its title", () =>
    Effect.gen(function* () {
      const { client, requests } = yield* fakeApi({
        [`PUT ${GITLAB}/merge_requests/5`]: { body: mergeRequest({ state: "closed" }) },
      })
      yield* GitLabService.use((service) =>
        Effect.all([
          service.setMergeRequestOpen("acme/app", 5, false),
          service.setMergeRequestOpen("acme/app", 5, true),
          service.setMergeRequestDraft("acme/app", { ...OPENED, title: "Add login" }, true),
          service.setMergeRequestDraft(
            "acme/app",
            { ...OPENED, title: "[Draft] WIP: Add login" },
            false,
          ),
        ]),
      ).pipe(Effect.provide(gitlab(client, "glpat")))
      assert.deepStrictEqual(
        (yield* Ref.get(requests)).map((request) => request.body),
        [
          { state_event: "close" },
          { state_event: "reopen" },
          { title: "Draft: Add login" },
          { title: "Add login" },
        ],
      )
    }),
  )

  it("reads every prefix GitLab takes for a draft", () => {
    expect(draftTitle("Add login", true)).toBe("Draft: Add login")
    expect(draftTitle("Draft: Add login", true)).toBe("Draft: Add login")
    expect(draftTitle("(Draft) Add login", false)).toBe("Add login")
    expect(draftTitle("draft - Add login", false)).toBe("Add login")
    expect(draftTitle("Drafting rules", false)).toBe("Drafting rules")
  })

  it.effect("lists the jobs of the latest pipeline, and nothing without one", () =>
    Effect.gen(function* () {
      const { client } = yield* fakeApi({
        [`GET ${GITLAB}/merge_requests/5/pipelines?per_page=1`]: { body: [{ id: 99 }] },
        [`GET ${GITLAB}/pipelines/99/jobs?per_page=100`]: {
          body: [
            {
              name: "lint",
              stage: "test",
              status: "success",
              web_url: "https://gitlab.com/acme/app/-/jobs/1",
              started_at: "2026-11-10T10:00:00Z",
              finished_at: "2026-11-10T10:01:00Z",
            },
            { name: "e2e", stage: "test", status: "failed", allow_failure: true },
          ],
        },
        [`GET ${GITLAB}/merge_requests/6/pipelines?per_page=1`]: { body: [] },
      })
      const [checks, none] = yield* GitLabService.use((service) =>
        Effect.all([service.checks("acme/app", 5), service.checks("acme/app", 6)]),
      ).pipe(Effect.provide(gitlab(client, "glpat")))
      assert.deepStrictEqual(
        checks.map((check) => [check.name, check.status, check.description]),
        [
          ["lint", "success", "test"],
          ["e2e", "neutral", "test"],
        ],
      )
      assert.deepStrictEqual(none, [])
    }),
  )

  it.effect("keeps human notes, inline ones with their file and line", () =>
    Effect.gen(function* () {
      const author = { username: "tanuki", avatar_url: null }
      const { client } = yield* fakeApi({
        [`GET ${GITLAB}/merge_requests/5/notes?sort=asc&order_by=created_at&per_page=100`]: {
          body: [
            {
              id: 1,
              body: "added 1 commit",
              author,
              created_at: "2026-11-10T10:00:00Z",
              system: true,
            },
            {
              id: 2,
              body: "Rename this",
              author,
              created_at: "2026-11-10T11:00:00Z",
              system: false,
              type: "DiffNote",
              position: { new_path: "src/login.ts", new_line: 12 },
            },
            { id: 3, body: "LGTM", author, created_at: "2026-11-10T12:00:00Z", system: false },
          ],
        },
      })
      const comments = yield* GitLabService.use((service) =>
        service.comments("acme/app", {
          forge: "gitlab",
          number: 5,
          title: "Add login",
          body: "",
          url: "https://gitlab.com/acme/app/-/merge_requests/5",
          state: "open",
          base: "main",
          head: "feat/login",
          headSha: "def456",
          author: "tanuki",
          createdAt: "2026-11-10T10:00:00Z",
          mergedAt: null,
        }),
      ).pipe(Effect.provide(gitlab(client, "glpat")))
      assert.deepStrictEqual(
        comments.map((comment) => [comment.kind, comment.path, comment.line, comment.url]),
        [
          ["inline", "src/login.ts", 12, "https://gitlab.com/acme/app/-/merge_requests/5#note_2"],
          ["comment", null, null, "https://gitlab.com/acme/app/-/merge_requests/5#note_3"],
        ],
      )
    }),
  )
})
