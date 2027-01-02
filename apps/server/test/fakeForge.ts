import { Effect, Layer } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { GitHubService } from "../src/services/GitHubService.ts"
import { GitHubToken } from "../src/services/GitHubToken.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { git } from "./helpers.ts"
import { addProject, setup, waitForStatus } from "./sessionHelpers.ts"

type Conclusion = "success" | "failure" | null

export interface Forge {
  sha: string
  state: "open" | "closed"
  draft: boolean
  mergedAt: string | null
  mergeState: string
  checks: Array<Conclusion>
  ranAt: string | null
  down: boolean
  refuses: boolean
}

export const MERGED_AT = "2030-01-01T00:00:00Z"

export const fakeForge = (extra: Partial<Forge> = {}) => {
  const forge: Forge = {
    sha: "abc123",
    state: "open",
    draft: false,
    mergedAt: null,
    mergeState: "clean",
    checks: ["success"],
    ranAt: null,
    down: false,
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
    completed_at: conclusion === null ? null : forge.ranAt,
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
      if (forge.down) return answer({ message: "Server Error" }, 500)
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

export const onGitHub = Effect.gen(function* () {
  const found = yield* setup()
  git(found.repo, "remote", "add", "origin", "https://github.com/acme/app.git")
  return found
})

export const threadIn = (projectId: string) =>
  Effect.gen(function* () {
    const sessions = yield* SessionService
    const session = yield* sessions.create({ projectId, prompt: "hello" })
    yield* waitForStatus(session.id, "idle")
    return session.id
  })

export const thread = (repo: string) =>
  Effect.gen(function* () {
    const project = yield* addProject(repo)
    git(repo, "checkout", "--quiet", "-b", "feat/login")
    git(repo, "update-ref", "refs/remotes/origin/feat/login", "feat/login")
    return yield* threadIn(project.id)
  })
