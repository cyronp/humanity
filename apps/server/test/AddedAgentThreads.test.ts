import { assert, describe, it } from "@effect/vitest"
import { Effect, Ref } from "effect"
import { fileURLToPath } from "node:url"
import { AddedAgents } from "../src/acp/AddedAgents.ts"
import { FakeAgentLog } from "../src/agent/AgentRunnerFake.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { addProject, eventually, services, setup, waitForStatus } from "./sessionHelpers.ts"

const FIXTURE = fileURLToPath(new URL("fixtures/added-agent.mjs", import.meta.url))

const addAgents = Effect.gen(function* () {
  const agents = yield* AddedAgents
  for (const name of ["Goose", "Other"]) {
    yield* agents.add({
      _tag: "Command",
      name,
      command: `"${process.execPath}" "${FIXTURE}"`,
    })
  }
})

describe("threads on an agent the human added", () => {
  it.live("run in Auto mode and in no other", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        yield* addAgents
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const at = { projectId: project.id, provider: "acp", prompt: "hello" } as const

        const asking = yield* Effect.flip(sessions.create({ ...at, autonomy: "ask" }))
        assert.strictEqual(asking._tag, "AgentRefused")
        const unknown = yield* Effect.flip(sessions.create({ ...at, model: "gone/fast" }))
        assert.strictEqual(unknown._tag, "AgentRefused")

        const thread = yield* sessions.create({ ...at, model: "goose/fast", autonomy: "auto" })
        const run = yield* eventually(
          "the run",
          Effect.flatMap(FakeAgentLog, (log) => Effect.map(Ref.get(log.runs), (runs) => runs[0])),
        )
        assert.isTrue(run.inAutoMode)
        for (const autonomy of ["plan", "ask", "accept_edits"] as const) {
          const refused = yield* Effect.flip(sessions.setAutonomy(thread.id, autonomy))
          assert.strictEqual(refused._tag, "AgentRefused")
        }
        assert.strictEqual(
          (yield* Effect.flip(sessions.sideChat(thread.id, "why?")))._tag,
          "AgentRefused",
        )
        assert.strictEqual((yield* sessions.get(thread.id)).autonomy, "auto")
      }).pipe(Effect.provide(services(home, () => [])))
    }),
  )

  it.live("go from one added agent to another by moving, not by a change of model", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        yield* addAgents
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({
          projectId: project.id,
          provider: "acp",
          autonomy: "auto",
        })
        assert.strictEqual(thread.model, "goose")
        assert.strictEqual((yield* sessions.setModel(thread.id, "goose/deep")).model, "goose/deep")
        assert.strictEqual((yield* sessions.setModel(thread.id, null)).model, "goose")
        const other = yield* Effect.flip(sessions.setModel(thread.id, "other/fast"))
        assert.strictEqual(other._tag, "AgentRefused")

        const moved = yield* sessions.switchProvider(thread.id, "acp", "other/fast")
        assert.strictEqual(moved.model, "other/fast")
        assert.strictEqual(moved.accountId, "other")
      }).pipe(Effect.provide(services(home, () => [])))
    }),
  )

  it.live("take no thread that asks", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        yield* addAgents
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({
          projectId: project.id,
          prompt: "hello",
          autonomy: "ask",
        })
        yield* waitForStatus(thread.id, "idle")
        const refused = yield* Effect.flip(sessions.switchProvider(thread.id, "acp", "goose"))
        assert.strictEqual(refused._tag, "ProviderSwitchUnavailable")
      }).pipe(Effect.provide(services(home, () => [])))
    }),
  )
})
