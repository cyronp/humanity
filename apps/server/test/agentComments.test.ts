import { assert, describe, it } from "@effect/vitest"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { Effect, Ref, Stream } from "effect"
import { FakeAgentLog, type FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { answerMcp, HumanityMcp } from "../src/mcp/HumanityMcp.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { git } from "./helpers.ts"
import { addProject, eventually, services, setup, waitForStatus } from "./sessionHelpers.ts"

const talks: FakeScript = () => [{ text: "ok" }]

const commentsOf = (sessionId: string) =>
  SessionService.use((sessions) =>
    Effect.map(Stream.runHead(sessions.subscribe(sessionId)), (first) =>
      first._tag === "Some" && first.value._tag === "Snapshot" ? first.value.agentComments : [],
    ),
  )

const agentCalls = (name: string, args: unknown) =>
  Effect.gen(function* () {
    const log = yield* FakeAgentLog
    const mcp = yield* HumanityMcp
    const server = (yield* Ref.get(log.runs)).at(-1)?.extensions.mcpServers["humanity"]
    const tools = mcp.toolsFor(server?.type === "http" ? server.headers["Authorization"] : "")
    assert.isDefined(tools)
    const answered = yield* answerMcp(tools, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    })
    return (
      answered.body as {
        readonly result: {
          readonly content: ReadonlyArray<{ readonly text: string }>
          readonly isError?: boolean
        }
      }
    ).result
  })

describe("an agent's comments on the changes", () => {
  it.live("stay on their lines until they are dismissed, also after a restart", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "one\ntwo\n" })
      git(repo, "checkout", "--quiet", "-b", "feat/login")
      writeFileSync(join(repo, "login.ts"), "export const login = 1\n")
      git(repo, "add", "--all")
      git(repo, "commit", "--quiet", "--message", "add login")
      writeFileSync(join(repo, "a.txt"), "one\nTWO\n")

      const threadId = yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        git(repo, "stash", "--quiet")
        git(repo, "checkout", "--quiet", "main")
        const project = yield* addProject(repo)
        git(repo, "checkout", "--quiet", "feat/login")
        git(repo, "stash", "pop", "--quiet")
        const thread = yield* sessions.create({ projectId: project.id, prompt: "review it" })
        yield* waitForStatus(thread.id, "idle")

        const seen: Array<number> = []
        yield* sessions.subscribe(thread.id).pipe(
          Stream.runForEach((event) =>
            Effect.sync(() => {
              if (event._tag === "AgentCommentsChanged") seen.push(event.comments.length)
            }),
          ),
          Effect.forkScoped,
        )
        yield* Effect.sleep("20 millis")

        const said = yield* agentCalls("comment_on_changes", {
          comments: [
            { path: "a.txt", line: 2, body: "Keep it lowercase." },
            { path: "a.txt", line: 2, removed: true, body: "Other files read this." },
            { path: "login.ts", line: 1, body: "Name what 1 means." },
            { path: "missing.ts", line: 1, body: "Nope" },
          ],
        })
        assert.isUndefined(said.isError)
        assert.include(said.content[0]?.text, "Left 3 comments")
        assert.include(said.content[0]?.text, "missing.ts has no changes")

        const left = yield* commentsOf(thread.id)
        assert.deepStrictEqual(
          left.map(({ path, side, line, lineText, scope, provider }) => ({
            path,
            side,
            line,
            lineText,
            scope,
            provider,
          })),
          [
            {
              path: "a.txt",
              side: "new",
              line: 2,
              lineText: "TWO",
              scope: "uncommitted",
              provider: "claude-code",
            },
            {
              path: "a.txt",
              side: "old",
              line: 2,
              lineText: "two",
              scope: "uncommitted",
              provider: "claude-code",
            },
            {
              path: "login.ts",
              side: "new",
              line: 1,
              lineText: "export const login = 1",
              scope: "branch",
              provider: "claude-code",
            },
          ],
        )

        const first = left[0]?.id ?? ""
        yield* sessions.dismissAgentComments(thread.id, [first])
        const resolved = yield* agentCalls("resolve_comments", { ids: [left[1]?.id] })
        assert.include(resolved.content[0]?.text, "Resolved 1 comment.")
        assert.include(resolved.content[0]?.text, "login.ts:1: Name what 1 means.")
        yield* eventually(
          "each change to be published",
          Effect.sync(() => (seen.length === 3 ? true : undefined)),
        )
        assert.deepStrictEqual(seen, [3, 2, 1])
        return thread.id
      }).pipe(Effect.scoped, Effect.provide(services(home, talks)))

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const left = yield* commentsOf(threadId)
        assert.deepStrictEqual(
          left.map((comment) => comment.body),
          ["Name what 1 means."],
        )
        yield* sessions.remove(threadId, { removeWorktree: false })
        const missing = yield* Effect.flip(sessions.dismissAgentComments(threadId, ["x"]))
        assert.strictEqual(missing._tag, "SessionNotFound")
      }).pipe(Effect.provide(services(home, talks)))
    }),
  )
})
