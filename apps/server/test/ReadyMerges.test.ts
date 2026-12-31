import { assert, describe, it } from "@effect/vitest"
import type { PullRequestCheck } from "@humanity/contracts"
import { Effect, Layer, Option, Stream } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { githubReadiness, gitlabReadiness } from "../src/services/forgeClient.ts"
import { GitHubService } from "../src/services/GitHubService.ts"
import { GitHubToken } from "../src/services/GitHubToken.ts"
import { MergedThreads } from "../src/services/MergedThreads.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { PullRequestFollower } from "../src/services/PullRequestFollower.ts"
import { PullRequestService } from "../src/services/PullRequestService.ts"
import { checksToWaitFor, ReadyMergePace } from "../src/services/ReadyMerges.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { git } from "./helpers.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

type Conclusion = "success" | "failure" | null

interface Forge {
  sha: string
  state: "open" | "closed"
  draft: boolean
  mergedAt: string | null
  mergeState: string
  checks: Array<Conclusion>
  refuses: boolean
}

const MERGED_AT = "2030-01-01T00:00:00Z"

const fakeForge = (extra: Partial<Forge> = {}) => {
  const forge: Forge = {
    sha: "abc123",
    state: "open",
    draft: false,
    mergedAt: null,
    mergeState: "clean",
    checks: ["success"],
    refuses: false,
    ...extra,
  }
  const merges: Array<unknown> = []
  const comments: Array<unknown> = []
  const pull = () => ({
    number: 7,
    title: "Add login",
    body: null,
    html_url: "https://github.com/acme/app/pull/7",
    state: forge.state,
    draft: forge.draft,
    merged_at: forge.mergedAt,
    mergeable_state: forge.mergeState,
    base: { ref: "main" },
    head: { ref: "feat/login", sha: forge.sha },
    user: { login: "octocat" },
    created_at: "2026-11-10T10:00:00Z",
  })
  const run = (conclusion: Conclusion, index: number) => ({
    name: `check ${index + 1}`,
    status: conclusion === null ? "in_progress" : "completed",
    conclusion,
    html_url: null,
    started_at: null,
    completed_at: null,
  })
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const { url, method } = request
      const answer = (body: unknown, status = 200) =>
        HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify(body), {
            status,
            headers: { "content-type": "application/json" },
          }),
        )
      const sent = () =>
        JSON.parse((request.body._tag === "Uint8Array" ? request.body.text : undefined) ?? "null")
      if (method === "PUT" && url.endsWith("/merge")) {
        merges.push(sent())
        if (forge.refuses) return answer({ message: "Pull Request is not mergeable" }, 405)
        forge.state = "closed"
        forge.mergedAt = MERGED_AT
        return answer({ merged: true })
      }
      if (method === "POST") {
        comments.push(sent())
        return answer({ id: 1 })
      }
      if (url.includes("/pulls?head=")) return answer([pull()])
      if (url.endsWith("/pulls/7")) return answer(pull())
      if (url.includes("/check-runs")) return answer({ check_runs: forge.checks.map(run) })
      if (url.includes("/status")) return answer({ statuses: [] })
      return answer([])
    }),
  )
  const layer = GitHubService.layer.pipe(
    Layer.provide(GitHubToken.layerTest("tok")),
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
  )
  return { forge, merges, comments, layer }
}

const onGitHub = Effect.gen(function* () {
  const found = yield* setup()
  git(found.repo, "remote", "add", "origin", "https://github.com/acme/app.git")
  return found
})

const threadIn = (projectId: string) =>
  Effect.gen(function* () {
    const sessions = yield* SessionService
    const session = yield* sessions.create({ projectId, prompt: "hello" })
    yield* waitForStatus(session.id, "idle")
    return session.id
  })

const thread = (repo: string) =>
  Effect.gen(function* () {
    const project = yield* addProject(repo)
    git(repo, "checkout", "--quiet", "-b", "feat/login")
    git(repo, "update-ref", "refs/remotes/origin/feat/login", "feat/login")
    return yield* threadIn(project.id)
  })

const daemon = (
  home: string,
  github: ReturnType<typeof fakeForge>,
  checksAppear: "0 millis" | "2 minutes" = "2 minutes",
) =>
  services(home, () => [{ text: "hi" }], undefined, undefined, github.layer).pipe(
    Layer.provide(Layer.succeed(ReadyMergePace, { checksAppear })),
  )

const turnOn = (sessionId: string, headSha = "abc123", comment = "") =>
  PullRequestService.use((pullRequests) =>
    pullRequests.mergeWhenReady(sessionId, { method: "squash", comment, headSha }),
  )

const feedOf = (sessionId: string) =>
  PullRequestService.use((pullRequests) =>
    pullRequests.watch(sessionId).pipe(Stream.runHead, Effect.map(Option.getOrThrow)),
  )

const askAgain = (sessionId: string) =>
  PullRequestService.use((pullRequests) => pullRequests.refresh(sessionId))

const waitsFor = (sessionId: string, reason: string) =>
  eventually(
    `the merge to wait for ${reason}`,
    Effect.map(feedOf(sessionId), (feed) =>
      feed.mergeWhenReady?.waitingFor === reason ? feed : undefined,
    ),
  )

const notices = (sessionId: string) =>
  Effect.map(contents(sessionId), ({ messages }) =>
    messages.flatMap(({ content }) => (content._tag === "notice" ? [content.text] : [])),
  )

const says = (sessionId: string, words: string) =>
  eventually(
    `a notice with "${words}"`,
    Effect.map(notices(sessionId), (all) => all.find((text) => text.includes(words))),
  )

describe("merge when ready", { timeout: 60_000 }, () => {
  it.live("merges once the checks pass, at the commit the human saw, and says so", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* onGitHub
      const github = fakeForge({ checks: [null, "success"] })
      yield* Effect.gen(function* () {
        const id = yield* thread(repo)
        yield* turnOn(id, "abc123", " Ship it ")
        yield* waitsFor(id, "1 check to finish")
        assert.deepStrictEqual(github.comments, [{ body: "Ship it" }])
        assert.lengthOf(github.merges, 0)

        github.forge.checks = ["success", "success"]
        yield* askAgain(id)
        assert.strictEqual(
          yield* says(id, "Merged"),
          "Merged #7 into main, squashed, once it was ready.",
        )
        assert.deepStrictEqual(github.merges, [{ merge_method: "squash", sha: "abc123" }])
        const feed = yield* feedOf(id)
        assert.strictEqual(feed.pullRequest?.state, "merged")
        assert.isNull(feed.mergeWhenReady)
      }).pipe(Effect.provide(daemon(home, github)))
    }),
  )

  it.live(
    "waits for a failing check, for GitHub's approval, and for checks that did not show",
    () =>
      Effect.gen(function* () {
        const { home, repo } = yield* onGitHub
        const github = fakeForge({ checks: ["failure", null] })
        yield* Effect.gen(function* () {
          const id = yield* thread(repo)
          yield* turnOn(id)
          yield* waitsFor(id, "1 failing check to pass")

          github.forge.checks = ["success", "success"]
          github.forge.mergeState = "blocked"
          yield* askAgain(id)
          yield* waitsFor(id, "an approval or a required check")

          github.forge.checks = []
          github.forge.mergeState = "clean"
          yield* askAgain(id)
          yield* waitsFor(id, "its checks to show up")
          assert.lengthOf(github.merges, 0)
        }).pipe(Effect.provide(daemon(home, github)))
      }),
  )

  it.live("merges a pull request without checks after giving them time to show up", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* onGitHub
      const github = fakeForge({ checks: [] })
      yield* Effect.gen(function* () {
        const id = yield* thread(repo)
        yield* turnOn(id)
        yield* says(id, "Merged #7")
      }).pipe(Effect.provide(daemon(home, github, "0 millis")))
    }),
  )

  it.live("turns itself off when new commits arrive, and refuses to start on old ones", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* onGitHub
      const github = fakeForge({ checks: [null] })
      yield* Effect.gen(function* () {
        const id = yield* thread(repo)
        const old = yield* Effect.flip(turnOn(id, "old999"))
        assert.include(old.message, "new commits since you looked")
        assert.isNull((yield* feedOf(id)).mergeWhenReady)

        yield* turnOn(id)
        yield* waitsFor(id, "1 check to finish")
        github.forge.sha = "def456"
        github.forge.checks = ["success"]
        yield* askAgain(id)
        yield* says(id, "#7 has new commits, so it no longer merges when ready.")
        assert.isNull((yield* feedOf(id)).mergeWhenReady)
        yield* askAgain(id)
        assert.lengthOf(github.merges, 0)
      }).pipe(Effect.provide(daemon(home, github)))
    }),
  )

  it.live("turns off when the human says so, or the pull request is closed or a draft", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* onGitHub
      const github = fakeForge({ checks: [null] })
      yield* Effect.gen(function* () {
        const pullRequests = yield* PullRequestService
        const id = yield* thread(repo)
        yield* turnOn(id)
        yield* pullRequests.mergeWhenReady(id, null)
        assert.isNull((yield* feedOf(id)).mergeWhenReady)

        yield* turnOn(id)
        github.forge.draft = true
        yield* askAgain(id)
        yield* says(id, "#7 is a draft again")

        const draft = yield* Effect.flip(turnOn(id))
        assert.include(draft.message, "is a draft")
        github.forge.draft = false
        yield* turnOn(id)
        github.forge.state = "closed"
        yield* askAgain(id)
        yield* says(id, "#7 was closed")
        assert.lengthOf(github.merges, 0)
      }).pipe(Effect.provide(daemon(home, github)))
    }),
  )

  it.live("goes on after a restart, and drops a merge whose thread was deleted", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* onGitHub
      const github = fakeForge({ checks: [null] })
      const id = yield* Effect.gen(function* () {
        const started = yield* thread(repo)
        yield* turnOn(started)
        yield* waitsFor(started, "1 check to finish")
        return started
      }).pipe(Effect.provide(daemon(home, github)))

      yield* Effect.gen(function* () {
        yield* waitsFor(id, "1 check to finish")
        const sessions = yield* SessionService
        const { projectId } = yield* sessions.get(id)
        yield* sessions.remove(id, { removeWorktree: false })
        const other = yield* threadIn(projectId)
        github.forge.checks = ["success"]
        yield* askAgain(other)
        yield* eventually(
          "the merge to be let go",
          Effect.map(feedOf(other), (feed) =>
            feed.checks[0]?.status === "success" && feed.mergeWhenReady === null ? true : undefined,
          ),
        )
        assert.lengthOf(github.merges, 0)
      }).pipe(Effect.provide(daemon(home, github)))
    }),
  )
})

describe("archiving merged threads", { timeout: 60_000 }, () => {
  const merged = (id: string) =>
    eventually(
      "the merged pull request",
      Effect.map(feedOf(id), (feed) => (feed.pullRequest?.state === "merged" ? true : undefined)),
    )
  const archivedAt = (id: string) =>
    SessionService.use((sessions) =>
      Effect.map(sessions.get(id), (session) => session.archivedAt ?? null),
    )

  it.live("archives a thread once, after its pull request merges, and only while it is on", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* onGitHub
      const github = fakeForge()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const preferences = yield* PreferencesService
        const { look } = yield* MergedThreads
        yield* preferences.setThreads({ archiveMergedSince: null })
        const id = yield* thread(repo)
        github.forge.state = "closed"
        github.forge.mergedAt = MERGED_AT
        yield* merged(id)
        yield* look
        assert.isNull(yield* archivedAt(id))

        yield* preferences.setThreads({ archiveMergedSince: "2031-01-01T00:00:00Z" })
        yield* look
        assert.isNull(yield* archivedAt(id))

        yield* preferences.setThreads({ archiveMergedSince: "2029-01-01T00:00:00Z" })
        yield* look
        assert.isNotNull(yield* archivedAt(id))
        assert.include(yield* notices(id), "Archived, now that #7 is merged.")

        yield* sessions.setArchived(id, false)
        yield* look
        assert.isNull(yield* archivedAt(id))
      }).pipe(Effect.provide(daemon(home, github)))
    }),
  )

  it.live("leaves a pinned thread, and one the human went on with after the merge", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* onGitHub
      const github = fakeForge({ state: "closed", mergedAt: "2020-01-01T00:00:00Z" })
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const preferences = yield* PreferencesService
        const { look } = yield* MergedThreads
        yield* preferences.setThreads({ archiveMergedSince: "2019-01-01T00:00:00Z" })
        const id = yield* thread(repo)
        yield* PullRequestFollower.use((follower) => follower.look)
        yield* merged(id)
        yield* look
        assert.isNull(yield* archivedAt(id))

        github.forge.mergedAt = MERGED_AT
        yield* sessions.setPinned(id, true)
        yield* askAgain(id)
        yield* eventually(
          "the later merge",
          Effect.map(feedOf(id), (feed) =>
            feed.pullRequest?.mergedAt === MERGED_AT ? true : undefined,
          ),
        )
        yield* look
        assert.isNull(yield* archivedAt(id))
        yield* sessions.setPinned(id, false)
        yield* look
        assert.isNotNull(yield* archivedAt(id))
      }).pipe(Effect.provide(daemon(home, github)))
    }),
  )
})

describe("what a merge waits for", () => {
  const check = (status: PullRequestCheck["status"]): PullRequestCheck => ({
    name: "check",
    status,
    description: null,
    url: null,
    startedAt: null,
    finishedAt: null,
  })
  const branches = { head: "feat/login", base: "main" }

  it("names failing checks before running ones, and nothing once all passed", () => {
    assert.strictEqual(
      checksToWaitFor([check("running"), check("failure"), check("cancelled")]),
      "2 failing checks to pass",
    )
    assert.strictEqual(checksToWaitFor([check("queued"), check("success")]), "1 check to finish")
    assert.isNull(checksToWaitFor([check("success"), check("skipped"), check("neutral")]))
  })

  it("merges only what the forge calls mergeable", () => {
    assert.strictEqual(githubReadiness("clean", branches).kind, "ready")
    assert.strictEqual(githubReadiness("unknown", branches).kind, "unsettled")
    for (const state of ["blocked", "behind", "dirty", "unstable", "draft", "new state"]) {
      assert.strictEqual(githubReadiness(state, branches).kind, "waiting", state)
    }
    assert.strictEqual(gitlabReadiness("mergeable", branches).kind, "ready")
    assert.strictEqual(gitlabReadiness("checking", branches).kind, "unsettled")
    for (const status of ["not_approved", "ci_must_pass", "conflict", "need_rebase", "other"]) {
      assert.strictEqual(gitlabReadiness(status, branches).kind, "waiting", status)
    }
  })
})
