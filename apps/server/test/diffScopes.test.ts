import { assert, describe, it } from "@effect/vitest"
import { appendFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Effect, Layer, Stream } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import type { FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { GitHubService } from "../src/services/GitHubService.ts"
import { GitHubToken } from "../src/services/GitHubToken.ts"
import { PullRequestService } from "../src/services/PullRequestService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { git } from "./helpers.ts"
import { addProject, contents, services, setup, waitForStatus } from "./sessionHelpers.ts"

const commitFile = (repo: string, name: string, content = `${name}\n`) => {
  writeFileSync(join(repo, name), content)
  git(repo, "add", "--all")
  git(repo, "commit", "--quiet", "--message", `add ${name}`)
}

const paths = (diff: { readonly files: ReadonlyArray<{ readonly filePath: string }> }) =>
  diff.files.map((file) => file.filePath).sort()

const gitHubWith = (base: string) => {
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const body = request.url.includes("/pulls?head=")
        ? [
            {
              number: 7,
              title: "Add login",
              body: null,
              html_url: "https://github.com/acme/app/pull/7",
              state: "open",
              draft: false,
              merged_at: null,
              base: { ref: base },
              head: { ref: "feat/login", sha: "abc123" },
              user: { login: "octocat" },
              created_at: "2026-11-10T10:00:00Z",
            },
          ]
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
  return GitHubService.layer.pipe(
    Layer.provide(GitHubToken.layerTest("tok")),
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
  )
}

const talks: FakeScript = () => [{ text: "ok" }]

describe("what a thread's diff covers", () => {
  it.live("shows the whole branch with its uncommitted work, and nothing the base did since", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "start\n" })
      git(repo, "checkout", "--quiet", "-b", "feat/login")
      commitFile(repo, "login.ts")
      git(repo, "checkout", "--quiet", "main")
      commitFile(repo, "elsewhere.ts")

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        git(repo, "checkout", "--quiet", "feat/login")
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")

        assert.deepStrictEqual(paths(yield* sessions.diff(session.id)), [])
        const committed = yield* sessions.diff(session.id, { scope: "branch" })
        assert.strictEqual(committed.base, "main")
        assert.deepStrictEqual(paths(committed), ["login.ts"])

        appendFileSync(join(repo, "a.txt"), "more  \n")
        writeFileSync(join(repo, "new.ts"), "new\n")
        assert.deepStrictEqual(paths(yield* sessions.diff(session.id)), ["a.txt", "new.ts"])
        assert.deepStrictEqual(paths(yield* sessions.diff(session.id, { scope: "branch" })), [
          "a.txt",
          "login.ts",
          "new.ts",
        ])
      }).pipe(Effect.provide(services(home, talks)))
    }),
  )

  it.live("on the default branch, shows what is not on origin, or what came after the start", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "start\n" })
      const start = git(repo, "rev-parse", "HEAD").trim()

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")
        commitFile(repo, "first.ts")
        commitFile(repo, "second.ts")

        const since = yield* sessions.diff(session.id, { scope: "branch" })
        assert.strictEqual(since.base, start)
        assert.deepStrictEqual(paths(since), ["first.ts", "second.ts"])

        git(repo, "update-ref", "refs/remotes/origin/main", "HEAD~1")
        const unpushed = yield* sessions.diff(session.id, { scope: "branch" })
        assert.strictEqual(unpushed.base, "origin/main")
        assert.deepStrictEqual(paths(unpushed), ["second.ts"])
      }).pipe(Effect.provide(services(home, talks)))
    }),
  )

  it.live("compares with the branch an open pull request goes into, once it is known", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "start\n" })
      git(repo, "remote", "add", "origin", "https://github.com/acme/app.git")
      git(repo, "checkout", "--quiet", "-b", "develop")
      commitFile(repo, "develop.ts")
      git(repo, "checkout", "--quiet", "-b", "feat/login")
      commitFile(repo, "login.ts")
      git(repo, "checkout", "--quiet", "main")

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const pullRequests = yield* PullRequestService
        const project = yield* addProject(repo)
        git(repo, "checkout", "--quiet", "feat/login")
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")

        const before = yield* pullRequests.diff(session.id, { scope: "branch" })
        assert.deepStrictEqual(paths(before), ["develop.ts", "login.ts"])

        yield* pullRequests.watch(session.id).pipe(Stream.take(1), Stream.runDrain)
        const after = yield* pullRequests.diff(session.id, { scope: "branch" })
        assert.strictEqual(after.base, "develop")
        assert.deepStrictEqual(paths(after), ["login.ts"])
        const listed = yield* pullRequests.commits(session.id)
        assert.strictEqual(listed.base, "develop")
        assert.lengthOf(listed.commits, 1)
      }).pipe(Effect.provide(services(home, talks, undefined, undefined, gitHubWith("develop"))))
    }),
  )

  it.live("reads one turn's changes with the same view options", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "one\ntwo\n" })
      const file = join(repo, "a.txt")
      const script: FakeScript = () => [
        { tool: "Write", input: { file_path: file, content: "one  \nthree\n" } },
        { text: "done" },
      ]

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "write" })
        yield* waitForStatus(session.id, "idle")
        const [changes] = (yield* contents(session.id)).turnChanges
        const scope = { turn: changes!.messageId }

        const plain = yield* sessions.diff(session.id, { scope })
        assert.deepStrictEqual(plain.files[0]?.hunks[0]?.lines, [
          "-one",
          "-two",
          "+one  ",
          "+three",
        ])
        const quiet = yield* sessions.diff(session.id, { scope, ignoreWhitespace: true })
        assert.deepStrictEqual(quiet.files[0]?.hunks[0]?.lines, [" one  ", "-two", "+three"])
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})
