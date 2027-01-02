import { assert, describe, it } from "@effect/vitest"
import { commandIn } from "@humanity/contracts"
import { Effect, Ref } from "effect"
import { claudeCommands } from "../src/agent/agentCommands.ts"
import { FakeAgentLog, type FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { SessionService } from "../src/services/SessionService.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

const CHANGELOG = { name: "changelog", description: "Write the changelog", hint: "[since]" }

const script: FakeScript = (prompt) =>
  prompt === "start" ? [{ commands: [CHANGELOG] }, { text: "Ready." }] : [{ text: "Done." }]

describe("an agent's own commands", () => {
  it("are found only at the very start of a message", () => {
    assert.strictEqual(commandIn("/changelog", [CHANGELOG]), CHANGELOG)
    assert.strictEqual(commandIn("/changelog monday", [CHANGELOG]), CHANGELOG)
    assert.isUndefined(commandIn("/changelogs", [CHANGELOG]))
    assert.isUndefined(commandIn("see /changelog", [CHANGELOG]))
    assert.isUndefined(commandIn("/src/changelog", [CHANGELOG]))
  })

  it("leave out Claude Code's settings, and keep what the human defined", () => {
    const names = claudeCommands([
      { name: "compact", builtin: true },
      { name: "config", builtin: true },
      { name: "auto-mode-setup", builtin: true },
      { name: "changelog" },
      { name: "a name with spaces" },
    ]).map(({ name }) => name)
    assert.deepStrictEqual(names, ["compact", "changelog"])
  })

  it.live("go alone, and what waited goes with the next message", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id })
        assert.deepStrictEqual(
          (yield* contents(session.id)).commands?.map(({ name }) => name),
          ["compact"],
        )
        yield* sessions.sendMessage(session.id, "start")
        yield* eventually(
          "the thread to offer what the agent said it takes",
          Effect.map(contents(session.id), ({ commands }) =>
            commands?.[0]?.name === "changelog" ? true : undefined,
          ),
        )
        yield* waitForStatus(session.id, "idle")
        yield* sessions.setAutonomy(session.id, "ask")
        yield* sessions.sendMessage(session.id, "/changelog monday")
        yield* waitForStatus(session.id, "idle")
        yield* sessions.sendMessage(session.id, "thanks")
        yield* waitForStatus(session.id, "idle")
        const prompts = yield* Ref.get(log.prompts)
        assert.strictEqual(prompts[1], "/changelog monday")
        assert.match(prompts[2] ?? "", /^.+\n\nthanks$/s)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})
