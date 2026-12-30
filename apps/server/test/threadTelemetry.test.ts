import { assert, describe, expect, it } from "@effect/vitest"
import type { Session, ThreadTelemetry as Telemetry } from "@humanity/contracts"
import { Effect, Layer, Option, Stream } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import type { FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { GitHubService } from "../src/services/GitHubService.ts"
import { GitHubToken } from "../src/services/GitHubToken.ts"
import { PullRequestService } from "../src/services/PullRequestService.ts"
import { PullRequestFollower } from "../src/services/PullRequestFollower.ts"
import { SessionService } from "../src/services/SessionService.ts"
import {
  pullRequestOwners,
  TelemetryPace,
  ThreadTelemetry,
} from "../src/services/ThreadTelemetry.ts"
import { git } from "./helpers.ts"
import { addProject, eventually, services, setup, waitForStatus } from "./sessionHelpers.ts"

const writes: FakeScript = (prompt) =>
  prompt.startsWith("write ")
    ? [
        {
          tool: "Write",
          input: { file_path: prompt.slice("write ".length), content: "one\ntwo\n" },
        },
        { text: "Done." },
      ]
    : [{ text: "Nothing to change." }]

const quick = Layer.succeed(TelemetryPace, { refresh: "50 millis", outside: "100 millis" })

const reported = (
  sessionId: string,
  description: string,
  accept: (telemetry: Telemetry) => boolean,
) =>
  eventually(
    description,
    Effect.gen(function* () {
      const telemetry = yield* ThreadTelemetry
      const latest = yield* telemetry.watch.pipe(Stream.runHead)
      const own = Option.getOrThrow(latest).find((entry) => entry.sessionId === sessionId)
      return own !== undefined && accept(own) ? own : undefined
    }),
  )

const start = (projectId: string, prompt: string, own = true) =>
  Effect.gen(function* () {
    const sessions = yield* SessionService
    const session = yield* sessions.create({
      projectId,
      prompt,
      ...(own ? { worktreeBase: "main" } : {}),
    })
    yield* waitForStatus(session.id, "idle")
    return yield* sessions.get(session.id)
  })

const commitAll = (cwd: string, message: string) => {
  git(cwd, "add", "--all")
  git(cwd, "commit", "--quiet", "--message", message)
}

const forge = (current: () => Record<string, unknown> | undefined) => {
  const requests: Array<string> = []
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      requests.push(request.url)
      const pull = current()
      const body = request.url.includes("/pulls?head=")
        ? pull === undefined
          ? []
          : [pull]
        : request.url.includes("/check-runs")
          ? { check_runs: [] }
          : request.url.includes("/status")
            ? { statuses: [] }
            : []
      return HttpClientResponse.fromWeb(
        request,
        new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }),
      )
    }),
  )
  return {
    requests,
    layer: GitHubService.layer.pipe(
      Layer.provide(GitHubToken.layerTest("tok")),
      Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
    ),
  }
}

const pullOf = (session: Session, fields: Record<string, unknown> = {}) => ({
  number: 7,
  title: "Add a file",
  body: null,
  html_url: "https://github.com/acme/app/pull/7",
  state: "open",
  draft: false,
  merged_at: null,
  base: { ref: "main" },
  head: { ref: session.branch, sha: git(session.worktreePath, "rev-parse", "HEAD").trim() },
  user: { login: "octocat" },
  created_at: "2026-11-10T10:00:00Z",
  ...fields,
})

describe("what a thread left to review", { timeout: 60_000 }, () => {
  it.live("shares a local project's origin for one refresh and picks up later changes", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const pulls = yield* PullRequestService
        const project = yield* addProject(repo)
        const session = yield* start(project.id, "inspect")
        const lookup = yield* pulls.projectLookup
        const targets = yield* Effect.forEach(
          Array.from({ length: 20 }, (_, i) => i),
          (i) => lookup.target({ ...session, branch: "branch-" + i }),
          { concurrency: 4 },
        )
        assert.isTrue(targets.every((target) => target === null))
        git(repo, "remote", "add", "origin", "https://github.com/acme/changed.git")
        assert.isNull(yield* lookup.target(session))
        const fresh = yield* pulls.projectLookup
        assert.deepInclude(yield* fresh.target(session), {
          forge: "github",
          fullName: "acme/changed",
        })
      }).pipe(Effect.provide(services(home, writes)))
    }),
  )

  it.live(
    "counts uncommitted files, then commits made outside Humanity, until they are merged",
    () =>
      Effect.gen(function* () {
        const { home, repo } = yield* setup()
        yield* Effect.gen(function* () {
          const project = yield* addProject(repo)
          const session = yield* start(project.id, "write a.ts")
          const telemetry = yield* ThreadTelemetry
          const head = telemetry.watch.pipe(Stream.runHead)
          const [renderer, desktop] = yield* Effect.all([head, head], { concurrency: "unbounded" })
          assert.strictEqual(Option.getOrThrow(renderer), Option.getOrThrow(desktop))
          const files = yield* reported(session.id, "a file to review", (t) => t.toReview !== null)
          assert.deepStrictEqual(files.toReview, {
            files: 1,
            additions: 2,
            deletions: 0,
            commits: 0,
          })

          commitAll(session.worktreePath, "add a")
          const commits = yield* reported(
            session.id,
            "a commit to review",
            (t) => t.toReview?.commits === 1,
          )
          assert.strictEqual(commits.toReview?.files, 0)
          assert.isNull(commits.diff)

          git(repo, "merge", "--quiet", "--no-edit", session.branch)
          yield* reported(session.id, "nothing left to review", (t) => t.toReview === null)
        }).pipe(Effect.provide(services(home, writes).pipe(Layer.provide(quick))))
      }),
  )

  it.live("gives threads that share the project's folder only the files each one changed", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const project = yield* addProject(repo)
        const first = yield* start(project.id, "write a.ts", false)
        const second = yield* start(project.id, "write b.ts", false)
        const chat = yield* start(project.id, "only talk", false)
        const both = (t: Telemetry) => t.diff?.files === 2
        assert.strictEqual((yield* reported(first.id, "both files", both)).toReview?.files, 1)
        assert.strictEqual((yield* reported(second.id, "both files", both)).toReview?.files, 1)
        assert.isNull((yield* reported(chat.id, "both files", both)).toReview)

        git(repo, "add", "a.ts")
        git(repo, "commit", "--quiet", "--message", "keep a")
        yield* reported(first.id, "nothing of the first left", (t) => t.toReview === null)
        assert.strictEqual(
          (yield* reported(second.id, "the second's file", (t) => t.diff?.files === 1)).toReview
            ?.files,
          1,
        )
      }).pipe(Effect.provide(services(home, writes).pipe(Layer.provide(quick))))
    }),
  )

  it.live("asks the forge about pushed branches only, and lets a merged one go", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      git(repo, "remote", "add", "origin", "https://github.com/acme/app.git")
      let pull: Record<string, unknown> | undefined
      const { requests, layer } = forge(() => pull)
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const follower = yield* PullRequestFollower
        const project = yield* addProject(repo)
        const session = yield* start(project.id, "write a.ts")
        commitAll(session.worktreePath, "add a")
        yield* follower.look
        yield* reported(session.id, "a commit to review", (t) => t.toReview?.commits === 1)
        assert.lengthOf(requests, 0)

        git(repo, "update-ref", `refs/remotes/origin/${session.branch}`, session.branch)
        pull = pullOf(session, { state: "closed", merged_at: "2026-11-19T10:00:00Z" })
        yield* follower.look
        const merged = yield* reported(
          session.id,
          "the merged pull request",
          (t) => t.pullRequest?.state === "merged" && t.toReview === null,
        )
        assert.deepInclude(merged.pullRequest, { number: 7, own: true })

        writeFileSync(join(session.worktreePath, "more.ts"), "three\n")
        commitAll(session.worktreePath, "go on after the merge")
        yield* reported(session.id, "the new commit", (t) => t.toReview?.commits === 1)

        const asked = requests.length
        yield* sessions.setArchived(session.id, true)
        yield* follower.look
        yield* sessions.setArchived(session.id, false)
        assert.lengthOf(requests, asked)
      }).pipe(
        Effect.provide(
          services(home, writes, undefined, undefined, layer).pipe(Layer.provide(quick)),
        ),
      )
    }),
  )
})

describe("pullRequestOwners", () => {
  it("names the latest thread of those on one pull request", () => {
    const session = (id: string, updatedAt: string, projectId = "p") =>
      ({ id, updatedAt, projectId }) as unknown as Session
    const sessions = [
      session("old", "2026-01-01"),
      session("new", "2026-01-02"),
      session("other project", "2026-01-01", "q"),
      session("none", "2026-01-03"),
    ]
    expect(pullRequestOwners(sessions, (each) => (each.id === "none" ? undefined : 7))).toEqual(
      new Set(["new", "other project"]),
    )
  })
})
