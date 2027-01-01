import { assert, describe, it, vi } from "@effect/vitest"
import { DEFAULT_PROJECT_SETTINGS, DEFAULT_WORKFLOW_PREFERENCES } from "@humanity/contracts"
import { Effect, Layer } from "effect"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { OutcomeService } from "../src/services/OutcomeService.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { makeFakePtyHost } from "../src/terminal/PtyHost.ts"
import { addProject, eventually, services, setup, waitForStatus } from "./sessionHelpers.ts"

// Real Git work: slow on Windows.
vi.setConfig({ testTimeout: 60_000 })

const osc = (payload: string) => `\x1b]${payload}\x07`

const shellIn = (repo: string) =>
  makeFakePtyHost({
    onSpawn: (pty) => void setTimeout(() => pty.print(`${osc("133;A")}$ `), 0),
    onWrite: (pty, data) => {
      if (!data.endsWith("\r")) return
      const broken = readFileSync(join(repo, "a.txt"), "utf8").includes("broken")
      pty.print(
        `${data.slice(0, -1)}\r\n${osc("133;C")}out\r\n${osc(`133;D;${broken ? 1 : 0}`)}${osc("133;A")}$ `,
      )
    },
  }).layer

const writes: FakeScript = (prompt) => [
  { tool: "Write", input: { file_path: "a.txt", content: `${prompt}\n` } },
  { text: "Done." },
]

const turn = (outcomes: boolean) =>
  PreferencesService.use((preferences) =>
    preferences.setWorkflow({ ...DEFAULT_WORKFLOW_PREFERENCES, outcomes }),
  )

const layer = (home: string, repo: string, script = writes) =>
  Layer.effectDiscard(turn(true)).pipe(
    Layer.provideMerge(
      services(home, script, undefined, undefined, undefined, undefined, shellIn(repo)),
    ),
  )

const checked = (repo: string, autoVerify = false) =>
  Effect.gen(function* () {
    const projects = yield* ProjectService
    const project = yield* addProject(repo)
    yield* projects.setSettings(project.id, {
      ...DEFAULT_PROJECT_SETTINGS,
      autoVerify,
      checks: [{ name: "unit", command: "node check.mjs", autoRun: true }],
    })
    return project
  })

const attemptOf = (sessionId: string, wanted: string) =>
  eventually(
    `the first evaluation to be ${wanted}`,
    Effect.gen(function* () {
      const outcomes = yield* OutcomeService
      const { attempts } = yield* outcomes.history
      const found = attempts.find((each) => each.sessionId === sessionId)
      return found?.first === wanted ? found : undefined
    }),
  )

describe("attempt outcomes", () => {
  it.live("keeps nothing while the tool is off", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "original\n" })
      yield* Effect.gen(function* () {
        yield* turn(false)
        const sessions = yield* SessionService
        const project = yield* checked(repo)
        const thread = yield* sessions.create({ projectId: project.id, prompt: "Fix the login" })
        yield* waitForStatus(thread.id, "idle")
        assert.deepStrictEqual((yield* (yield* OutcomeService).history).attempts, [])
      }).pipe(Effect.provide(layer(home, repo)))
    }),
  )

  it.live("keeps the first evaluation when a retry passes, and counts the retry", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "original\n" })
      const id = yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* checked(repo)
        const thread = yield* sessions.create({
          projectId: project.id,
          model: "opus",
          prompt: "Fix the broken login",
        })
        yield* waitForStatus(thread.id, "idle")
        yield* sessions.runChecks(thread.id)
        const first = yield* attemptOf(thread.id, "failed")
        assert.strictEqual(first.kind, "single")
        assert.strictEqual(first.category, "debugging")
        yield* sessions.sendMessage(thread.id, "Try again")
        yield* waitForStatus(thread.id, "idle")
        yield* sessions.runChecks(thread.id)
        const runs = yield* sessions.checkRuns(thread.id)
        assert.strictEqual(runs[0]?.suites[0]?.result?.outcome, "passed")
        return thread.id
      }).pipe(Effect.provide(layer(home, repo)))
      yield* Effect.gen(function* () {
        const outcomes = yield* OutcomeService
        const sessions = yield* SessionService
        const kept = yield* attemptOf(id, "failed")
        assert.strictEqual(kept.sessionId, id)
        yield* outcomes.setExcluded([id], true)
        assert.isTrue((yield* outcomes.history).attempts[0]?.excluded)
        yield* sessions.remove(id, { removeWorktree: false })
        assert.lengthOf((yield* outcomes.history).attempts, 1)
        yield* outcomes.reset
        assert.lengthOf((yield* outcomes.history).attempts, 0)
      }).pipe(Effect.provide(layer(home, repo)))
    }),
  )

  it.live("takes the agent's own pass as the verdict when the files did not change since", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "original\n" })
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* checked(repo, true)
        const thread = yield* sessions.create({ projectId: project.id, prompt: "Add a page" })
        yield* waitForStatus(thread.id, "idle")
        assert.isNotNull((yield* attemptOf(thread.id, "passed")).verifiedAt)
        assert.deepStrictEqual(
          (yield* sessions.checkRuns(thread.id)).map((run) => run.trigger),
          ["agent"],
        )
      }).pipe(
        Effect.provide(
          layer(home, repo, (prompt) => [
            { tool: "Write", input: { file_path: "a.txt", content: `${prompt}\n` } },
            { tool: "mcp__humanity__run_checks", input: {} },
            { text: "Done." },
          ]),
        ),
      )
    }),
  )

  it.live("gives a thread that changed models no single model to credit", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "original\n" })
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({
          projectId: project.id,
          model: "opus",
          prompt: "Add a page",
        })
        yield* waitForStatus(thread.id, "idle")
        yield* sessions.setModel(thread.id, "sonnet")
        const outcomes = yield* OutcomeService
        const [attempt] = (yield* outcomes.history).attempts
        assert.strictEqual(attempt?.kind, "mixed")
        const fork = yield* sessions.fork(thread.id, undefined)
        yield* sessions.sendMessage(fork.id, "Go on")
        yield* waitForStatus(fork.id, "idle")
        const forked = (yield* outcomes.history).attempts.find((each) => each.sessionId === fork.id)
        assert.strictEqual(forked?.kind, "forked")
      }).pipe(Effect.provide(layer(home, repo)))
    }),
  )
})
