import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { addProject, services, setup, waitForStatus } from "./sessionHelpers.ts"

const script: FakeScript = () => [{ text: "Done." }]

describe("organizing threads", () => {
  it.live("pins and archives a thread, and a new message brings it back", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")

        const pinned = yield* sessions.setPinned(session.id, true)
        assert.isString(pinned.pinnedAt)
        const archived = yield* sessions.setArchived(session.id, true)
        assert.isString(archived.archivedAt)
        assert.isNull(archived.pinnedAt, "archiving unpins")

        yield* sessions.sendMessage(session.id, "again")
        yield* waitForStatus(session.id, "idle")
        const [back] = (yield* sessions.list(project.id)).filter((each) => each.id === session.id)
        assert.isNull(back?.archivedAt ?? null, "a new message unarchives")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("keeps notes the agent never sees", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")
        assert.deepStrictEqual(yield* sessions.notes(session.id), { text: "", updatedAt: null })
        const saved = yield* sessions.setNotes(session.id, "- check the migration")
        assert.strictEqual(saved.text, "- check the migration")
        assert.strictEqual((yield* sessions.notes(session.id)).text, "- check the migration")
        yield* sessions.setNotes(session.id, "")
        assert.deepStrictEqual(yield* sessions.notes(session.id), { text: "", updatedAt: null })
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("counts the time a thread worked and sat idle", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")
        yield* Effect.sleep("50 millis")
        const time = yield* sessions.timeSpent(session.id)
        assert.isAbove(time.workingMs + time.idleMs, 0)
        assert.isAtLeast(time.idleMs, 40)
        assert.strictEqual(time.waitingMs, 0)

        const report = yield* sessions.usageReport({
          from: new Date(Date.now() - 60_000).toISOString(),
          to: new Date(Date.now() + 60_000).toISOString(),
          utcOffsetMinutes: 0,
        })
        assert.strictEqual(report.timeBySession?.[0]?.sessionId, session.id)
        assert.isAtLeast(report.time?.idleMs ?? 0, 40)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})
