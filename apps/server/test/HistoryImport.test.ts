import { assert, describe, it } from "@effect/vitest"
import { Effect, Ref } from "effect"
import { SqlClient } from "effect/sql"
import { FakeAgentLog } from "../src/agent/AgentRunnerFake.ts"
import type { TestConversation } from "../src/claude/ClaudeHistory.ts"
import { HistoryImport } from "../src/services/HistoryImport.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { addProject, contents, services, setup, tags, waitForStatus } from "./sessionHelpers.ts"

const conversation = (
  sessionId: string,
  lastModified: number,
  prompts: ReadonlyArray<string>,
): TestConversation => ({
  sessionId,
  title: `Conversation ${sessionId}`,
  gitBranch: "feature",
  createdAt: Date.UTC(2026, 10, 1),
  lastModified,
  entries: prompts.flatMap((prompt, index) => [
    {
      type: "user",
      message: { role: "user", content: prompt },
      timestamp: new Date(Date.UTC(2026, 10, 1, 0, index)).toISOString(),
    },
    {
      type: "assistant",
      message: { role: "assistant", content: [{ type: "text", text: `Answer to ${prompt}` }] },
      timestamp: new Date(Date.UTC(2026, 10, 1, 0, index, 30)).toISOString(),
    },
  ]),
})

describe("HistoryImport", () => {
  it.live("imports the project's Claude Code conversations into its history, once", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const history = {
        [repo]: [
          conversation("cli-1", Date.UTC(2026, 10, 2), ["Fix the login bug"]),
          {
            ...conversation("cli-2", Date.UTC(2026, 10, 3), []),
            entries: [
              {
                type: "user",
                isCompletedLocalCommand: true,
                message: { role: "user", content: "<command-name>/clear</command-name>" },
              },
            ],
          },
        ],
      }

      yield* Effect.gen(function* () {
        const imports = yield* HistoryImport
        const sessions = yield* SessionService
        const project = yield* addProject(repo)

        assert.strictEqual(yield* imports.syncProject(project.id), 1)
        assert.strictEqual(yield* imports.syncProject(project.id), 0)

        const [thread, ...others] = yield* sessions.list(project.id)
        assert.strictEqual(others.length, 0)
        assert.strictEqual(thread?.origin, "claude-code")
        assert.strictEqual(thread?.status, "ended")
        assert.strictEqual(thread?.sdkSessionId, "cli-1")
        assert.strictEqual(thread?.title, "Conversation cli-1")
        assert.strictEqual(thread?.branch, "feature")
        assert.strictEqual(thread?.worktreePath, project.localPath)
        assert.strictEqual(thread?.updatedAt, new Date(Date.UTC(2026, 10, 2)).toISOString())

        const snapshot = yield* contents(thread?.id ?? "")
        assert.deepStrictEqual(tags(snapshot.messages), ["user", "assistant"])
      }).pipe(
        Effect.provide(
          services(
            home,
            () => [],
            () => history,
          ),
        ),
      )
    }),
  )

  it.live("refreshes a thread while its transcript changes, until it is continued here", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      let history = { [repo]: [conversation("cli-1", 1000, ["one"])] }

      yield* Effect.gen(function* () {
        const imports = yield* HistoryImport
        const sessions = yield* SessionService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        yield* imports.syncProject(project.id)
        const [thread] = yield* sessions.list(project.id)
        const id = thread?.id ?? ""

        history = { [repo]: [conversation("cli-1", 2000, ["one", "two"])] }
        assert.strictEqual(yield* imports.syncProject(project.id), 1)
        assert.deepStrictEqual(tags((yield* contents(id)).messages), [
          "user",
          "assistant",
          "user",
          "assistant",
        ])
        assert.strictEqual((yield* sessions.list(project.id)).length, 1)

        yield* sessions.sendMessage(id, "three")
        yield* waitForStatus(id, "idle")
        const runs = yield* Ref.get(log.runs)
        assert.strictEqual(runs[0]?.resume, "cli-1")
        assert.strictEqual(runs[0]?.cwd, project.localPath)
        const continued = yield* contents(id)
        assert.deepStrictEqual(tags(continued.messages).slice(4, 6), ["notice", "user"])

        history = { [repo]: [conversation("cli-1", 3000, ["one", "two", "elsewhere"])] }
        assert.strictEqual(yield* imports.syncProject(project.id), 0)
        assert.deepStrictEqual(tags((yield* contents(id)).messages), tags(continued.messages))
      }).pipe(
        Effect.provide(
          services(
            home,
            () => [{ text: "ok" }],
            () => history,
          ),
        ),
      )
    }),
  )

  it.live("adds only what is new to a conversation, and rewrites from the first change", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const asks = {
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }],
        },
        timestamp: "2026-11-01T01:00:00.000Z",
      }
      const answers = {
        type: "user",
        message: {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "t1", content: "a.txt" }],
        },
        timestamp: "2026-11-01T01:00:01.000Z",
      }
      const opening = conversation("cli-1", 1000, ["alpha", "bravo"])
      let history: Record<string, ReadonlyArray<TestConversation>> = {
        [repo]: [{ ...opening, entries: [...opening.entries, asks] }],
      }

      yield* Effect.gen(function* () {
        const imports = yield* HistoryImport
        const sessions = yield* SessionService
        const sql = yield* SqlClient.SqlClient
        const project = yield* addProject(repo)
        yield* imports.syncProject(project.id)
        const [thread] = yield* sessions.list(project.id)
        const id = thread?.id ?? ""
        const rows = sql<{ readonly row: number }>`
          SELECT rowid AS row FROM messages WHERE session_id = ${id} ORDER BY rowid
        `.pipe(Effect.map((found) => found.map(({ row }) => row)))
        const indexed = sql<{ readonly body: string }>`
          SELECT body FROM search_index WHERE session_id = ${id} ORDER BY rowid
        `.pipe(Effect.map((found) => found.map(({ body }) => body)))
        const call = Effect.map(contents(id), ({ toolCalls }) =>
          toolCalls.map(({ status, output }) => [status, output?.content]),
        )
        const first = yield* rows
        assert.lengthOf(first, 5)
        assert.deepStrictEqual(yield* call, [["failed", undefined]])

        history = {
          [repo]: [
            { ...opening, lastModified: 2000, entries: [...opening.entries, asks, answers] },
          ],
        }
        assert.strictEqual(yield* imports.syncProject(project.id), 1)
        const grown = yield* rows
        assert.deepStrictEqual(grown.slice(0, 5), first)
        assert.lengthOf(grown, 6)
        assert.deepStrictEqual(yield* call, [["succeeded", "a.txt"]])
        assert.lengthOf(yield* indexed, 5)

        const edited = conversation("cli-1", 3000, ["alpha", "charlie"])
        history = { [repo]: [edited] }
        assert.strictEqual(yield* imports.syncProject(project.id), 1)
        assert.deepStrictEqual((yield* rows).slice(0, 2), first.slice(0, 2))
        assert.deepStrictEqual(yield* call, [])
        assert.deepStrictEqual(yield* indexed, [
          "alpha",
          "Answer to alpha",
          "charlie",
          "Answer to charlie",
        ])
      }).pipe(
        Effect.provide(
          services(
            home,
            () => [],
            () => history,
          ),
        ),
      )
    }),
  )

  it.live("leaves out conversations Humanity itself started", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const history: Record<string, ReadonlyArray<TestConversation>> = {}

      yield* Effect.gen(function* () {
        const imports = yield* HistoryImport
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const own = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        const ran = yield* waitForStatus(own.id, "idle")
        history[repo] = [conversation(ran.sdkSessionId ?? "", Date.now(), ["hello"])]

        assert.strictEqual(yield* imports.syncProject(project.id), 0)
        assert.strictEqual((yield* sessions.list(project.id)).length, 1)
      }).pipe(
        Effect.provide(
          services(
            home,
            () => [{ text: "hi" }],
            () => history,
          ),
        ),
      )
    }),
  )

  it.live("keeps ended threads of Humanity's own closed", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const own = yield* sessions.create({ projectId: project.id })
        yield* sessions.end(own.id, { removeWorktree: false })
        const refused = yield* Effect.flip(sessions.sendMessage(own.id, "again"))
        assert.strictEqual(refused._tag, "SessionEnded")
      }).pipe(Effect.provide(services(home, () => [])))
    }),
  )

  it.live("imports nothing while the human has the import turned off", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const history = { [repo]: [conversation("cli-1", 1000, ["one"])] }

      yield* Effect.gen(function* () {
        const imports = yield* HistoryImport
        const preferences = yield* PreferencesService
        const sessions = yield* SessionService
        const project = yield* addProject(repo)

        yield* preferences.setHistory({ importFromCli: false })
        assert.strictEqual(yield* imports.syncProject(project.id), 0)
        assert.strictEqual((yield* sessions.list(project.id)).length, 0)

        yield* preferences.setHistory({ importFromCli: true })
        assert.strictEqual(yield* imports.syncProject(project.id), 1)
      }).pipe(
        Effect.provide(
          services(
            home,
            () => [],
            () => history,
          ),
        ),
      )
    }),
  )
})
