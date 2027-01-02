import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { join } from "node:path"
import type { FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { answerMcp } from "../src/mcp/HumanityMcp.ts"
import { OutsideApps } from "../src/mcp/OutsideApps.ts"
import { makeOutsideTools, OUTSIDE_TOOL_DEFINITIONS } from "../src/mcp/outsideTools.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { addProject, contents, services, setup, waitForStatus } from "./sessionHelpers.ts"

const connect = (name: string) =>
  Effect.gen(function* () {
    const apps = yield* OutsideApps
    const projects = yield* ProjectService
    const sessions = yield* SessionService
    const { key, url, app } = yield* apps.add(name)
    const call = (tool: string, args: unknown = {}) =>
      Effect.gen(function* () {
        const known = yield* apps.appFor(`Bearer ${key}`)
        if (known === undefined) return { text: "401", isError: true }
        const outside = makeOutsideTools({
          app: known,
          apps,
          projects: projects.list,
          threads: sessions.outside,
        })
        const { body } = yield* answerMcp(
          { outside },
          { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } },
        )
        const { result, error } = body as {
          readonly result?: {
            readonly content: readonly [{ readonly text: string }]
            readonly isError?: boolean
          }
          readonly error?: { readonly message: string }
        }
        return {
          text: result?.content[0].text ?? error?.message ?? "",
          isError: result === undefined || result.isError === true,
        }
      })
    return { key, url, id: app.id, call }
  })

const openIn = (projectId: string, call: Effect.Success<ReturnType<typeof connect>>["call"]) =>
  Effect.gen(function* () {
    const said = yield* call("open_thread", { project_id: projectId, prompt: "Fix the range" })
    assert.isFalse(said.isError, said.text)
    return /thread_id: ([\w-]+)/.exec(said.text)?.[1] ?? ""
  })

const reply: FakeScript = () => [{ text: "The range is fixed." }]
const command: FakeScript = () => [{ tool: "Bash", input: { command: "npm test" } }]

describe("an app outside Humanity", () => {
  it.live("opens a thread in a project and reads its reply", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const project = yield* addProject(repo)
        const { call } = yield* connect("Claude desktop")
        assert.include((yield* call("project_list")).text, `(id: ${project.id})`)
        const id = yield* openIn(project.id, call)
        yield* waitForStatus(id, "idle")
        assert.include(
          (yield* call("thread_result", { thread_id: id })).text,
          "The range is fixed.",
        )
        assert.include((yield* call("thread_list")).text, id)
        const { messages } = yield* contents(id)
        assert.deepInclude(messages[0]?.content, {
          _tag: "notice",
          text: "Opened by Claude desktop.",
        })
      }).pipe(Effect.provide(services(home, reply)))
    }),
  )

  it.live("works in the mode the human set for the project", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const project = yield* addProject(repo)
        const projects = yield* ProjectService
        const sessions = yield* SessionService
        const { call } = yield* connect("Claude desktop")
        yield* projects.setDefaultAutonomy(project.id, "auto")
        const alone = yield* openIn(project.id, call)
        yield* waitForStatus(alone, "idle")
        assert.strictEqual((yield* sessions.get(alone)).autonomy, "auto")

        yield* projects.setDefaultAutonomy(project.id, "ask")
        const id = yield* openIn(project.id, call)
        yield* waitForStatus(id, "waiting_for_human")
        assert.strictEqual((yield* sessions.get(id)).autonomy, "ask")
        const said = yield* call("thread_result", { thread_id: id })
        assert.include(said.text, "waiting for the human")

        yield* projects.setDefaultAutonomy(project.id, "plan")
        const planned = yield* openIn(project.id, call)
        assert.strictEqual((yield* sessions.get(planned)).autonomy, "plan")
      }).pipe(Effect.provide(services(home, command)))
    }),
  )

  it.live("sees no thread but its own, and has no other tool", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const project = yield* addProject(repo)
        const sessions = yield* SessionService
        const mine = yield* sessions.create({ projectId: project.id, title: "The human's" })
        const first = yield* connect("First")
        const second = yield* connect("Second")
        const theirs = yield* openIn(project.id, first.call)
        yield* waitForStatus(theirs, "idle")
        assert.strictEqual(
          (yield* second.call("thread_list")).text,
          "You have opened no thread yet.",
        )
        for (const id of [mine.id, theirs]) {
          for (const tool of ["thread_result", "thread_send", "thread_diff", "thread_cancel"]) {
            const said = yield* second.call(tool, { thread_id: id, prompt: "Hello", wait: false })
            assert.isTrue(said.isError, tool)
            assert.include(said.text, "No thread you opened", tool)
          }
        }
        for (const tool of ["terminal_open", "mcp_server_update", "tool_call", "request_secret"]) {
          assert.strictEqual((yield* second.call(tool)).text, `Unknown tool: ${tool}`)
        }
      }).pipe(Effect.provide(services(home, reply)))
    }),
  )

  it.live("is shown its key once, and is refused once removed", () =>
    Effect.gen(function* () {
      const { home } = yield* setup()
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const apps = yield* OutsideApps
        const { key, id, call } = yield* connect("Claude desktop")
        const path = join(home, "outside-apps.json")
        assert.notInclude(yield* fs.readFileString(path), key)
        if (process.platform !== "win32") {
          assert.strictEqual((yield* fs.stat(path)).mode & 0o777, 0o600)
        }
        assert.isUndefined(yield* apps.appFor(undefined))
        assert.isUndefined(yield* apps.appFor(`Bearer ${key}x`))
        assert.strictEqual(
          (yield* Effect.flip(apps.add(" claude DESKTOP "))).reason,
          'There already is a "claude DESKTOP".',
        )
        assert.isFalse((yield* call("project_list")).isError)
        assert.isNotNull((yield* apps.list)[0]?.lastUsedAt)
        yield* apps.remove(id)
        assert.strictEqual((yield* call("project_list")).text, "401")
        assert.notInclude(yield* fs.readFileString(path), id)
      }).pipe(Effect.provide(services(home, reply)))
    }),
  )

  it.effect("is told how Humanity works, and gets its own tools", () =>
    Effect.gen(function* () {
      const tools = { outside: () => Effect.succeed({ text: "", isError: false }) }
      const ask = (method: string) => answerMcp(tools, { jsonrpc: "2.0", id: 1, method })
      const { body: listed } = yield* ask("tools/list")
      assert.deepStrictEqual(
        (listed as { result: { tools: ReadonlyArray<{ name: string }> } }).result.tools.map(
          (tool) => tool.name,
        ),
        OUTSIDE_TOOL_DEFINITIONS.map((tool) => tool.name),
      )
      const { body: hello } = yield* ask("initialize")
      assert.include(
        (hello as { result: { instructions: string } }).result.instructions,
        "Humanity",
      )
    }),
  )
})
