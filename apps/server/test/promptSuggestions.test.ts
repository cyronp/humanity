import { assert, describe, it } from "@effect/vitest"
import type { SessionEvent } from "@humanity/contracts"
import { Effect, Fiber, Queue, Ref, Stream } from "effect"
import { FakeAgentLog, type FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

const script: FakeScript = (prompt) => {
  switch (prompt) {
    case "fix it":
      return [{ text: "Fixed." }, { suggestion: "run the tests" }]
    case "hang":
      return [{ hang: true }]
    case "build":
      return [
        { text: "Building." },
        { suggestion: "wait for the build" },
        { afterwards: [{ text: "Built." }, { wait: true }] },
      ]
    default:
      return [{ text: "Done." }]
  }
}

const waitForSuggestion = (sessionId: string, suggestion: string | null) =>
  eventually(
    `the suggestion to be ${suggestion}`,
    Effect.map(contents(sessionId), (snapshot) =>
      snapshot.suggestion === suggestion ? true : undefined,
    ),
  )

describe("suggested messages", () => {
  it.live("come after the turn, stay out of the transcript and go with the next message", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "fix it" })
        yield* waitForSuggestion(session.id, "run the tests")
        const { messages } = yield* contents(session.id)
        assert.isFalse(messages.some(({ content }) => content._tag === "other"))

        const seen: Array<SessionEvent> = []
        const watching = yield* sessions.subscribe(session.id).pipe(
          Stream.takeUntil((event) => {
            seen.push(event)
            return event._tag === "SessionStatusChanged" && event.status === "running"
          }),
          Stream.runDrain,
          Effect.forkChild,
        )
        yield* Effect.sleep("50 millis")
        yield* sessions.sendMessage(session.id, "hang")
        yield* Fiber.join(watching)
        assert.deepStrictEqual(
          seen.flatMap((event) => (event._tag === "SuggestionChanged" ? [event.suggestion] : [])),
          [null],
        )
        assert.isNull((yield* contents(session.id)).suggestion)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("go when the agent carries on by itself", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const { wakeUps } = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "build" })
        yield* waitForSuggestion(session.id, "wait for the build")
        yield* Queue.offer(wakeUps, undefined)
        yield* waitForStatus(session.id, "running")
        yield* waitForSuggestion(session.id, null)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("go when the thread ends", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "fix it" })
        yield* waitForSuggestion(session.id, "run the tests")
        yield* sessions.end(session.id, { removeWorktree: false })
        assert.isNull((yield* contents(session.id)).suggestion)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("are not asked for once the human turns them off", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const preferences = yield* PreferencesService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        yield* sessions.create({ projectId: project.id, prompt: "fix it" })
        yield* preferences.setComposer({ suggestPrompts: false })
        const quiet = yield* sessions.create({ projectId: project.id, prompt: "fix it" })
        yield* waitForStatus(quiet.id, "idle")
        assert.deepStrictEqual(
          (yield* Ref.get(log.runs)).map((run) => run.suggestsPrompts),
          [true, false],
        )
        assert.isNull((yield* contents(quiet.id)).suggestion)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})
