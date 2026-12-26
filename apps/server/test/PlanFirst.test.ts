import { assert, describe, it } from "@effect/vitest"
import {
  type Approval,
  type Autonomy,
  PLAN_TOOL,
  PROPOSED_PLAN_LIMIT,
  type ToolCall,
} from "@humanity/contracts"
import { Effect, type Layer, Ref, type Scope } from "effect"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { FakeAgentLog, type FakeScript, type FakeStep } from "../src/agent/AgentRunnerFake.ts"
import { AUTONOMY_NOTE_PREFIX } from "../src/agent/instructions.ts"
import { DecisionRepo } from "../src/db/DecisionRepo.ts"
import { ApprovalService } from "../src/services/ApprovalService.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

const PLAN = "1. Add the picker to `reports.ts`\n2. Test it"
const TITLE = "Let the reports page pick its dates"

const propose = (plan = PLAN): FakeStep => ({ tool: PLAN_TOOL, input: { title: TITLE, plan } })
const write = (name: string): FakeStep => ({
  tool: "Write",
  input: { file_path: name, content: "changed\n" },
})
const run = (command: string): FakeStep => ({ tool: "Bash", input: { command } })

const pending = (sessionId: string, toolName: string = PLAN_TOOL) =>
  eventually(
    `${toolName} waiting for the human`,
    Effect.map(contents(sessionId), ({ approvals }) =>
      approvals
        .flatMap((approval: Approval) =>
          approval._tag === "confirmation" ? [approval.confirmation] : [],
        )
        .find((asked) => asked.status === "pending" && asked.toolName === toolName),
    ),
  )

const callsOf = (sessionId: string, toolName: string) =>
  Effect.map(contents(sessionId), ({ toolCalls }) =>
    toolCalls.filter((call: ToolCall) => call.toolName === toolName),
  )

const start = (repo: string, autonomy: Autonomy = "plan") =>
  Effect.gen(function* () {
    const sessions = yield* SessionService
    const project = yield* addProject(repo)
    const session = yield* sessions.create({
      projectId: project.id,
      prompt: "Let the reports page pick its dates",
      autonomy,
    })
    return { sessions, project, session }
  })

type Daemon = Layer.Success<ReturnType<typeof services>>

const inThread = <A, E>(
  script: FakeScript,
  test: (repo: string) => Effect.Effect<A, E, Daemon | Scope.Scope>,
) =>
  Effect.gen(function* () {
    const { home, repo } = yield* setup({ "data.txt": "before\n" })
    return yield* test(repo).pipe(Effect.provide(services(home, script)))
  })

describe("Plan first", () => {
  it.live("refuses every file change without asking, even one the human always allows", () =>
    inThread(
      (_prompt, turn) =>
        turn === 1 ? [write("asked.txt")] : [write("data.txt"), { text: "I could not." }],
      (repo) =>
        Effect.gen(function* () {
          const { sessions, project, session } = yield* start(repo, "ask")
          const approvals = yield* ApprovalService
          const asked = yield* eventually(
            "a change",
            Effect.map(contents(session.id), (snapshot) => {
              const [first] = snapshot.approvals
              return first?._tag === "change" ? first.change : undefined
            }),
          )
          yield* approvals.decideChange(asked.id, { decision: "allow", allowForSession: true })
          yield* waitForStatus(session.id, "idle")

          yield* sessions.setAutonomy(session.id, "plan")
          yield* sessions.sendMessage(session.id, "Now the other file")
          yield* waitForStatus(session.id, "idle")

          assert.strictEqual(
            readFileSync(join(session.worktreePath, "data.txt"), "utf8"),
            "before\n",
          )
          const [, refused] = yield* callsOf(session.id, "Write")
          assert.strictEqual(refused?.status, "denied")
          assert.include(refused?.output?.content ?? "", "Plan first")
          const { approvals: all } = yield* contents(session.id)
          assert.lengthOf(all, 1)
          const [refusal] = yield* DecisionRepo.use((decisions) =>
            decisions.list({ projectId: project.id }),
          )
          assert.strictEqual(refusal?.decidedBy, "humanity")
          assert.strictEqual(refusal?.autonomy, "plan")
        }),
    ),
  )

  it.live("asks before a command, and lets reads run", () =>
    inThread(
      () => [
        { tool: "Read", input: { file_path: "data.txt" } },
        run("git log --oneline"),
        { text: "Looked around." },
      ],
      (repo) =>
        Effect.gen(function* () {
          const { session } = yield* start(repo)
          const approvals = yield* ApprovalService
          const asked = yield* pending(session.id, "Bash")
          assert.strictEqual((yield* callsOf(session.id, "Read"))[0]?.status, "succeeded")
          yield* approvals.decideConfirmation(asked.id, { decision: "allow" })
          yield* waitForStatus(session.id, "idle")
          assert.strictEqual((yield* callsOf(session.id, "Bash"))[0]?.status, "succeeded")
        }),
    ),
  )

  it.live("waits on the plan, then starts in the mode the human picked, with their note", () =>
    inThread(
      () => [propose(), write("reports.ts"), run("npm test"), { text: "Done." }],
      (repo) =>
        Effect.gen(function* () {
          const { sessions, session } = yield* start(repo)
          const approvals = yield* ApprovalService
          const asked = yield* pending(session.id)
          yield* waitForStatus(session.id, "waiting_for_human")
          assert.deepStrictEqual(asked.input, { title: TITLE, plan: PLAN })
          const [call] = yield* callsOf(session.id, PLAN_TOOL)
          assert.strictEqual(asked.toolUseId, call?.toolUseId)

          const accepted = yield* approvals.decideConfirmation(asked.id, {
            decision: "allow",
            comment: "Keep the old URL working",
            startIn: "accept_edits",
          })
          assert.strictEqual(accepted.status, "allowed")
          assert.strictEqual(accepted.comment, "Keep the old URL working")

          yield* pending(session.id, "Bash")
          assert.isTrue(existsSync(join(session.worktreePath, "reports.ts")))
          const now = yield* sessions.get(session.id)
          assert.strictEqual(now.autonomy, "accept_edits")
          assert.isNull(now.afterPlan)
          const [done] = yield* callsOf(session.id, PLAN_TOOL)
          assert.strictEqual(done?.status, "succeeded")
          assert.include(done?.output?.content ?? "", "The human accepted the plan.")
          assert.include(done?.output?.content ?? "", "They added: Keep the old URL working")
          assert.include(done?.output?.content ?? "", "Accept edits")
        }),
    ),
  )

  it.live("goes back to the mode from before when the human picks none", () =>
    inThread(
      (_prompt, turn) => (turn === 2 ? [propose(), { text: "On it." }] : [{ text: "OK." }]),
      (repo) =>
        Effect.gen(function* () {
          const { sessions, session } = yield* start(repo, "accept_edits")
          const approvals = yield* ApprovalService
          const log = yield* FakeAgentLog
          yield* waitForStatus(session.id, "idle")
          const planning = yield* sessions.setAutonomy(session.id, "plan")
          assert.strictEqual(planning.afterPlan, "accept_edits")

          yield* sessions.sendMessage(session.id, "Plan it")
          const asked = yield* pending(session.id)
          yield* approvals.decideConfirmation(asked.id, { decision: "allow" })
          yield* waitForStatus(session.id, "idle")
          assert.strictEqual((yield* sessions.get(session.id)).autonomy, "accept_edits")

          yield* sessions.sendMessage(session.id, "Thanks")
          yield* waitForStatus(session.id, "idle")
          const last = (yield* Ref.get(log.prompts)).at(-1) ?? ""
          assert.notInclude(last, "[Humanity]")
        }),
    ),
  )

  it.live("sends back what the human wants changed, and stays in Plan first", () =>
    inThread(
      () => [propose(), propose("1. Add the picker\n2. Test it\n3. Update the docs")],
      (repo) =>
        Effect.gen(function* () {
          const { sessions, session } = yield* start(repo)
          const approvals = yield* ApprovalService
          const first = yield* pending(session.id)
          yield* approvals.decideConfirmation(first.id, {
            decision: "deny",
            comment: "Update the docs too",
          })
          const second = yield* pending(session.id)
          assert.notStrictEqual(second.id, first.id)
          const [turnedDown] = yield* callsOf(session.id, PLAN_TOOL)
          assert.strictEqual(turnedDown?.status, "denied")
          assert.include(turnedDown?.output?.content ?? "", "They said: Update the docs too")
          assert.strictEqual((yield* sessions.get(session.id)).autonomy, "plan")
        }),
    ),
  )

  it.live("tells the agent to wait when the human keeps planning without saying more", () =>
    inThread(
      () => [propose(), { text: "I am listening." }],
      (repo) =>
        Effect.gen(function* () {
          const { sessions, session } = yield* start(repo)
          const approvals = yield* ApprovalService
          const asked = yield* pending(session.id)
          yield* approvals.decideConfirmation(asked.id, { decision: "deny" })
          yield* waitForStatus(session.id, "idle")
          const [call] = yield* callsOf(session.id, PLAN_TOOL)
          assert.include(call?.output?.content ?? "", "wait for their next message")
          assert.strictEqual((yield* sessions.get(session.id)).autonomy, "plan")
        }),
    ),
  )

  it.live("drops the plan when the human stops the agent", () =>
    inThread(
      () => [propose()],
      (repo) =>
        Effect.gen(function* () {
          const { sessions, session } = yield* start(repo)
          yield* pending(session.id)
          yield* sessions.interrupt(session.id)
          yield* waitForStatus(session.id, "interrupted")
          const { approvals } = yield* contents(session.id)
          const [asked] = approvals
          assert.strictEqual(
            asked?._tag === "confirmation" ? asked.confirmation.status : undefined,
            "expired",
          )
          assert.strictEqual((yield* sessions.get(session.id)).autonomy, "plan")
        }),
    ),
  )

  it.live("asks nobody about a plan that is empty or far too long", () =>
    inThread(
      () => [propose("  "), propose("x".repeat(PROPOSED_PLAN_LIMIT + 1)), { text: "Sorry." }],
      (repo) =>
        Effect.gen(function* () {
          const { session } = yield* start(repo)
          yield* waitForStatus(session.id, "idle")
          const calls = yield* callsOf(session.id, PLAN_TOOL)
          assert.deepStrictEqual(
            calls.map((call) => call.status),
            ["failed", "failed"],
          )
          assert.include(calls[0]?.output?.content ?? "", "The human saw no plan")
          assert.lengthOf((yield* contents(session.id)).approvals, 0)
        }),
    ),
  )

  it.live("keeps the mode of a thread that proposes a plan because the human asked for one", () =>
    inThread(
      () => [propose(), write("reports.ts")],
      (repo) =>
        Effect.gen(function* () {
          const { sessions, project, session } = yield* start(repo, "auto")
          const approvals = yield* ApprovalService
          const asked = yield* pending(session.id)
          yield* approvals.decideConfirmation(asked.id, { decision: "allow" })
          yield* waitForStatus(session.id, "idle")
          assert.isTrue(existsSync(join(session.worktreePath, "reports.ts")))
          assert.strictEqual((yield* sessions.get(session.id)).autonomy, "auto")
          const accepted = (yield* DecisionRepo.use((decisions) =>
            decisions.list({ projectId: project.id }),
          )).find((decision) => decision.toolName === PLAN_TOOL)
          assert.strictEqual(accepted?.decidedBy, "human")
          assert.strictEqual(accepted?.summary, `Proposed a plan: ${TITLE}`)
        }),
    ),
  )

  it.live("reminds the agent with each message while it plans", () =>
    inThread(
      () => [{ text: "OK." }],
      (repo) =>
        Effect.gen(function* () {
          const { sessions, session } = yield* start(repo)
          const log = yield* FakeAgentLog
          yield* waitForStatus(session.id, "idle")
          yield* sessions.sendMessage(session.id, "What about the API?")
          yield* waitForStatus(session.id, "idle")
          yield* sessions.setAutonomy(session.id, "ask")
          yield* sessions.setAutonomy(session.id, "plan")
          yield* sessions.sendMessage(session.id, "And the docs?")
          yield* waitForStatus(session.id, "idle")

          const [run] = yield* Ref.get(log.runs)
          assert.include(run?.workspace ?? "", "Plan first")
          const [first, second, third] = yield* Ref.get(log.prompts)
          assert.include(first ?? "", "This thread is in Plan first mode")
          assert.include(second ?? "", "This thread is in Plan first mode")
          assert.include(third ?? "", AUTONOMY_NOTE_PREFIX)
          assert.notInclude(third ?? "", "This thread is in Plan first mode")
        }),
    ),
  )

  it.live("starts from the project's default and gives an opened thread no more freedom", () =>
    inThread(
      (prompt) =>
        prompt.includes("Open one")
          ? [
              {
                tool: "mcp__humanity__open_thread",
                input: { title: "Child", prompt: "Look at the API" },
              },
            ]
          : [{ text: "OK." }],
      (repo) =>
        Effect.gen(function* () {
          const sessions = yield* SessionService
          const project = yield* addProject(repo)
          yield* PreferencesService.use((preferences) =>
            preferences.setPinnedDefaults({ autonomy: "accept_edits", effort: null, model: null }),
          )
          yield* ProjectService.use((projects) => projects.setDefaultAutonomy(project.id, "plan"))

          const plain = yield* sessions.create({ projectId: project.id, prompt: "Hi" })
          assert.strictEqual(plain.autonomy, "plan")
          assert.strictEqual(plain.afterPlan, "accept_edits")

          const opener = yield* sessions.create({
            projectId: project.id,
            prompt: "Open one",
            autonomy: "ask",
          })
          assert.isNull(opener.afterPlan)
          const child = yield* eventually(
            "the opened thread",
            Effect.map(sessions.list(project.id), (all) =>
              all.find((session) => session.parentId === opener.id),
            ),
          )
          assert.strictEqual(child.autonomy, "plan")
          assert.strictEqual(child.afterPlan, "ask")
        }),
    ),
  )
})
