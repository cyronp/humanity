import { assert, describe, it } from "@effect/vitest"
import type { Approval } from "@humanity/contracts"
import { Effect, Ref } from "effect"
import { SqlClient } from "effect/sql"
import { FakeAgentLog, type FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { ApprovalService } from "../src/services/ApprovalService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { baseLayer } from "./helpers.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

const script: FakeScript = (prompt) =>
  prompt === "slow"
    ? [{ hang: true }]
    : prompt === "ask"
      ? [{ tool: "Bash", input: { command: "echo hi" }, output: "hi" }, { text: "asked" }]
      : [{ text: `answered ${prompt}` }]

const pendingConfirmation = (sessionId: string) =>
  eventually(
    "a pending confirmation",
    Effect.map(contents(sessionId), (snapshot) => {
      const found = snapshot.approvals.find(
        (approval): approval is Extract<Approval, { _tag: "confirmation" }> =>
          approval._tag === "confirmation" && approval.confirmation.status === "pending",
      )
      return found?.confirmation
    }),
  )

const turnStarted = (sessionId: string) =>
  eventually(
    "the turn to start",
    Effect.map(contents(sessionId), (snapshot) =>
      snapshot.messages.some((message) => message.content._tag === "system_init")
        ? true
        : undefined,
    ),
  )

const userTexts = (sessionId: string) =>
  Effect.map(contents(sessionId), (snapshot) =>
    snapshot.messages.flatMap((message) =>
      message.content._tag === "user" ? [message.content.text] : [],
    ),
  )

describe("queued messages", () => {
  it.live(
    "deduplicates submissions, edits queued text in place and protects against stale edits",
    () =>
      Effect.gen(function* () {
        const { home, repo } = yield* setup()
        yield* Effect.gen(function* () {
          const sessions = yield* SessionService
          const project = yield* addProject(repo)
          const thread = yield* sessions.create({ projectId: project.id, prompt: "slow" })
          yield* turnStarted(thread.id)
          const submit = sessions.submitMessage(thread.id, "one", [], [], {
            commandId: "00000000-0000-4000-8000-000000000000",
          })
          assert.strictEqual(yield* submit, "queued")
          assert.strictEqual(yield* submit, "queued")
          const { queued } = yield* contents(thread.id)
          assert.lengthOf(queued, 1)
          yield* sessions.editQueued(thread.id, queued[0]!.id, "one", "two")
          assert.strictEqual(
            (yield* Effect.flip(sessions.editQueued(thread.id, queued[0]!.id, "one", "three")))
              ._tag,
            "QueueUnavailable",
          )
          assert.strictEqual((yield* contents(thread.id)).queued[0]?.text, "two")
          yield* sessions.interrupt(thread.id)
        }).pipe(Effect.provide(services(home, script)))
      }),
  )
  it.live("continues a bounded goal without checks or human input", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({ projectId: project.id })
        yield* sessions.goal(thread.id, {
          _tag: "start",
          spec: { objective: "Finish writing", maxTurns: 3, checks: false, delegate: true },
        })
        yield* eventually(
          "completed goal",
          Effect.map(contents(thread.id), (s) =>
            s.goal?.status === "completed" ? true : undefined,
          ),
        )
        assert.deepStrictEqual(yield* userTexts(thread.id), [
          "/goal Finish writing",
          "Continue goal \u00b7 2/3",
        ])
        yield* sessions.goal(thread.id, { _tag: "clear" })
        assert.isUndefined((yield* contents(thread.id)).goal)
      }).pipe(
        Effect.provide(
          services(home, (_, turn) => [{ text: turn === 1 ? "GOAL_CONTINUE" : "GOAL_COMPLETE" }]),
        ),
      )
    }),
  )
  it.live("separates the side conversation and leaves the parent history alone", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const parent = yield* sessions.create({ projectId: project.id, prompt: "start" })
        yield* waitForStatus(parent.id, "idle")
        const child = yield* sessions.sideChat(parent.id, "why?")
        yield* waitForStatus(child.id, "idle")
        assert.strictEqual(child.relation, "side")
        assert.strictEqual(child.parentId, parent.id)
        assert.deepStrictEqual(yield* userTexts(parent.id), ["start"])
        assert.deepStrictEqual(yield* userTexts(child.id), ["why?"])
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
  it.live("waits while the agent works and goes on its own when the turn ends", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const approvals = yield* ApprovalService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({
          projectId: project.id,
          prompt: "ask",
          autonomy: "ask",
        })
        const confirmation = yield* pendingConfirmation(session.id)

        yield* sessions.sendMessage(session.id, "then this")
        yield* sessions.sendMessage(session.id, "and this")
        const waiting = yield* contents(session.id)
        assert.deepStrictEqual(
          waiting.queued.map((each) => each.text),
          ["then this", "and this"],
        )
        assert.deepStrictEqual(yield* userTexts(session.id), ["ask"])
        assert.deepStrictEqual(yield* Ref.get(log.prompts), ["ask"])

        yield* approvals.decideConfirmation(confirmation.id, { decision: "allow" })
        yield* eventually(
          "both queued messages sent",
          Effect.map(Ref.get(log.prompts), (prompts) =>
            prompts.length === 3 ? prompts : undefined,
          ),
        )
        yield* waitForStatus(session.id, "idle")
        assert.deepStrictEqual(yield* Ref.get(log.prompts), ["ask", "then this", "and this"])
        assert.deepStrictEqual(yield* userTexts(session.id), ["ask", "then this", "and this"])
        assert.lengthOf((yield* contents(session.id)).queued, 0)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("stays queued after the human stops the agent, until sent or taken back", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "slow" })
        yield* waitForStatus(session.id, "running")

        yield* sessions.sendMessage(session.id, "keep me", [{ name: "a.txt", data: "aGk=" }])
        yield* sessions.sendMessage(session.id, "edit me")
        yield* sessions.interrupt(session.id)
        yield* waitForStatus(session.id, "interrupted")
        const queued = (yield* contents(session.id)).queued
        assert.deepStrictEqual(
          queued.map((each) => [each.text, each.attachments]),
          [
            ["keep me", ["a.txt"]],
            ["edit me", []],
          ],
        )

        const taken = yield* sessions.unqueue(session.id, queued[1]!.id)
        assert.deepStrictEqual(taken, { text: "edit me", attachments: [] })
        const gone = yield* Effect.flip(sessions.unqueue(session.id, queued[1]!.id))
        assert.strictEqual(gone._tag, "QueueUnavailable")

        yield* sessions.sendQueuedNow(session.id, queued[0]!.id)
        yield* waitForStatus(session.id, "idle")
        assert.deepStrictEqual((yield* Ref.get(log.prompts)).at(-1), "keep me")
        assert.deepStrictEqual(
          (yield* Ref.get(log.sent)).at(-1)?.attachments.map((file) => file.name),
          ["a.txt"],
        )
        assert.lengthOf((yield* contents(session.id)).queued, 0)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("sends now into the running turn when the agent takes it", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "slow" })
        yield* turnStarted(session.id)

        yield* sessions.sendMessage(session.id, "also check the tests")
        const [queued] = (yield* contents(session.id)).queued
        yield* sessions.sendQueuedNow(session.id, queued!.id)

        assert.deepStrictEqual(
          (yield* Ref.get(log.steered)).map((message) => message.text),
          ["also check the tests"],
        )
        assert.deepStrictEqual(yield* Ref.get(log.prompts), ["slow"])
        assert.deepStrictEqual(yield* userTexts(session.id), ["slow", "also check the tests"])
        assert.lengthOf((yield* contents(session.id)).queued, 0)

        yield* sessions.sendMessage(session.id, "with a file", [{ name: "b.txt", data: "aGk=" }])
        const [withFile] = (yield* contents(session.id)).queued
        const refused = yield* Effect.flip(sessions.sendQueuedNow(session.id, withFile!.id))
        assert.strictEqual(refused._tag, "QueueUnavailable")
        assert.lengthOf((yield* contents(session.id)).queued, 1)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("goes in the order the human put it in", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "slow" })
        yield* waitForStatus(session.id, "running")
        yield* sessions.sendMessage(session.id, "one")
        yield* sessions.sendMessage(session.id, "two")
        yield* sessions.sendMessage(session.id, "three")
        const [one, two, three] = (yield* contents(session.id)).queued

        yield* sessions.reorderQueue(session.id, [three!.id, one!.id, "gone"])
        const texts = Effect.map(contents(session.id), (snapshot) =>
          snapshot.queued.map((each) => each.text),
        )
        assert.deepStrictEqual(yield* texts, ["three", "one", "two"])

        yield* sessions.sendMessage(session.id, "four")
        assert.deepStrictEqual(yield* texts, ["three", "one", "two", "four"])
        yield* sessions.unqueue(session.id, two!.id)
        assert.deepStrictEqual(yield* texts, ["three", "one", "four"])
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("stops the agent first when the human asks, and leaves the queue alone", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "slow" })
        yield* turnStarted(session.id)
        yield* sessions.sendMessage(session.id, "later")

        yield* sessions.sendMessage(session.id, "instead", [], [], { stopFirst: true })
        yield* eventually(
          "the new message and then the queued one",
          Effect.map(Ref.get(log.prompts), (prompts) =>
            prompts.length === 3 ? prompts : undefined,
          ),
        )
        yield* waitForStatus(session.id, "idle")
        assert.deepStrictEqual(yield* Ref.get(log.prompts), ["slow", "instead", "later"])
        assert.lengthOf((yield* contents(session.id)).queued, 0)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("holds a timed message until its time, while others go", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "first" })
        yield* waitForStatus(session.id, "idle")

        const sendAt = new Date(Date.now() + 3_600_000).toISOString()
        yield* sessions.sendMessage(session.id, "timed", [], [], { sendAt })
        const [waiting] = (yield* contents(session.id)).queued
        assert.strictEqual(waiting?.sendAt, sendAt)

        yield* sessions.sendMessage(session.id, "second")
        yield* waitForStatus(session.id, "idle")
        assert.deepStrictEqual(yield* Ref.get(log.prompts), ["first", "second"])

        yield* sessions.sendMessage(session.id, "soon", [], [], {
          sendAt: new Date(Date.now() + 300).toISOString(),
        })
        yield* eventually(
          "the message that is due",
          Effect.map(Ref.get(log.prompts), (prompts) =>
            prompts.length === 3 ? prompts : undefined,
          ),
        )
        assert.strictEqual((yield* Ref.get(log.prompts)).at(-1), "soon")
        assert.deepStrictEqual(
          (yield* contents(session.id)).queued.map((message) => message.text),
          ["timed"],
        )
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("keeps a timed message that came due mid-turn for the end of the turn", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const approvals = yield* ApprovalService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({
          projectId: project.id,
          prompt: "ask",
          autonomy: "ask",
        })
        const confirmation = yield* pendingConfirmation(session.id)

        yield* sessions.sendMessage(session.id, "timed", [], [], {
          sendAt: new Date(Date.now() + 300).toISOString(),
        })
        yield* eventually(
          "the message to be due",
          Effect.map(contents(session.id), ({ queued }) =>
            queued.length === 1 && queued[0]?.sendAt === undefined ? true : undefined,
          ),
        )
        assert.deepStrictEqual(yield* Ref.get(log.prompts), ["ask"])

        yield* approvals.decideConfirmation(confirmation.id, { decision: "allow" })
        yield* eventually(
          "the timed message after the turn",
          Effect.map(Ref.get(log.prompts), (prompts) =>
            prompts.includes("timed") ? prompts : undefined,
          ),
        )
        assert.lengthOf((yield* contents(session.id)).queued, 0)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("sends a timed message that came due while Humanity was closed", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const sessionId = yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "first" })
        yield* waitForStatus(session.id, "idle")
        yield* sessions.sendMessage(session.id, "timed", [], [], {
          sendAt: new Date(Date.now() + 3_600_000).toISOString(),
        })
        return session.id
      }).pipe(Effect.provide(services(home, script)))

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* sql`UPDATE queued_messages SET send_at = ${new Date(Date.now() - 1_000).toISOString()}`
      }).pipe(Effect.provide(baseLayer(home)))
      yield* Effect.gen(function* () {
        const log = yield* FakeAgentLog
        yield* eventually(
          "the timed message after the restart",
          Effect.map(Ref.get(log.prompts), (prompts) =>
            prompts.includes("timed") ? prompts : undefined,
          ),
        )
        assert.lengthOf((yield* contents(sessionId)).queued, 0)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

describe("a fresh session", () => {
  it.live("drops the agent's session and carries the conversation in a handoff", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "first" })
        yield* waitForStatus(session.id, "idle")

        const fresh = yield* sessions.startFresh(session.id)
        assert.isNull(fresh.sdkSessionId)
        const divider = (yield* contents(session.id)).messages.at(-1)?.content
        assert.deepInclude(divider, { _tag: "provider_switch", fresh: true, resumed: false })

        const again = yield* Effect.flip(sessions.startFresh(session.id))
        assert.strictEqual(again._tag, "FreshSessionUnavailable")

        yield* sessions.sendMessage(session.id, "second")
        yield* waitForStatus(session.id, "idle")
        const runs = yield* Ref.get(log.runs)
        assert.lengthOf(runs, 2)
        assert.isUndefined(runs[1]?.resume)
        const prompt = (yield* Ref.get(log.prompts)).at(-1) ?? ""
        assert.include(prompt, "started a fresh session in this thread")
        assert.include(prompt, "first")
        assert.isTrue(prompt.endsWith("second"))
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("waits for the agent to stop working", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "slow" })
        yield* turnStarted(session.id)
        const refused = yield* Effect.flip(sessions.startFresh(session.id))
        assert.strictEqual(refused._tag, "FreshSessionUnavailable")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})
