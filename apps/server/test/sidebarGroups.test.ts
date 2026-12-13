import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { addProject, services, setup, waitForStatus } from "./sessionHelpers.ts"

const script: FakeScript = () => [{ text: "Done." }]

describe("the human's groups", () => {
  it.live("nests groups three deep, moves threads in and out, and keeps them on removal", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "a\n" })
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")

        const work = yield* sessions.addSidebarGroup("  Work ", null)
        assert.strictEqual(work.name, "Work")
        const client = yield* sessions.addSidebarGroup("Acme", work.id)
        const deepest = yield* sessions.addSidebarGroup("API", client.id)
        const tooDeep = yield* Effect.flip(sessions.addSidebarGroup("More", deepest.id))
        assert.strictEqual(tooDeep._tag, "SidebarGroupTooDeep")
        const personal = yield* sessions.addSidebarGroup("Personal", null)
        assert.deepStrictEqual(
          (yield* sessions.sidebarGroups).map(({ name, position }) => [name, position]),
          [
            ["Work", 0],
            ["Acme", 0],
            ["API", 0],
            ["Personal", 1],
          ],
        )

        const moved = yield* sessions.setSidebarGroup(session.id, deepest.id)
        assert.strictEqual(moved.sidebarGroupId, deepest.id)
        const missing = yield* Effect.flip(sessions.setSidebarGroup(session.id, "nope"))
        assert.strictEqual(missing._tag, "SidebarGroupNotFound")

        const forked = yield* sessions.fork(session.id, undefined)
        assert.strictEqual(forked.sidebarGroupId, deepest.id, "a fork starts in its source's group")

        yield* sessions.removeSidebarGroup(client.id)
        const groups = yield* sessions.sidebarGroups
        assert.strictEqual(groups.find((group) => group.id === deepest.id)?.parentId, work.id)
        assert.strictEqual((yield* sessions.get(session.id)).sidebarGroupId, deepest.id)
        yield* sessions.removeSidebarGroup(deepest.id)
        assert.strictEqual((yield* sessions.get(session.id)).sidebarGroupId, work.id)

        const renamed = yield* sessions.renameSidebarGroup(personal.id, "Home")
        assert.strictEqual(renamed.name, "Home")
        const out = yield* sessions.setSidebarGroup(session.id, null)
        assert.isNull(out.sidebarGroupId)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})
