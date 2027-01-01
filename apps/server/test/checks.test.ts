import { assert, describe, it } from "@effect/vitest"
import { checksMessage, DEFAULT_PROJECT_SETTINGS } from "@humanity/contracts"
import { existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Effect, Ref } from "effect"
import { SqlClient } from "effect/sql"
import { git } from "./helpers.ts"
import { FakeAgentLog } from "../src/agent/AgentRunnerFake.ts"
import { ApprovalService } from "../src/services/ApprovalService.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { makeFakePtyHost } from "../src/terminal/PtyHost.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

const osc = (payload: string) => `\x1b]${payload}\x07`

const fakeShell = (onCommand?: () => void) =>
  makeFakePtyHost({
    onSpawn: (pty) => void setTimeout(() => pty.print(`${osc("133;A")}$ `), 0),
    onWrite: (pty, data) => {
      if (!data.endsWith("\r")) return
      onCommand?.()
      const command = data.slice(0, -1)
      const failing = command.includes("npm test")
      const output = failing ? "FAIL login.test.ts\r\nexpected 2, got 3\r\n" : "all good\r\n"
      pty.print(
        `${command}\r\n${osc("133;C")}${output}${osc(`133;D;${failing ? 1 : 0}`)}${osc("133;A")}$ `,
      )
    },
  })

const withShell = (home: string, script: Parameters<typeof services>[1] = () => []) =>
  services(home, script, undefined, undefined, undefined, undefined, fakeShell().layer)

describe("running a project's checks", () => {
  it.live("keeps revision evidence across edits, retries and daemon restarts", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "original\n" })
      const file = join(repo, "a.txt")
      const extra = join(repo, "new file.txt")
      let edit = true
      const shell = fakeShell(() => {
        if (edit) writeFileSync(file, "during check\n")
        edit = false
      })
      const id = yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          checks: [{ name: "lint", command: "npm run lint", autoRun: true }],
        })
        const thread = yield* sessions.create({ projectId: project.id, prompt: "hi" })
        yield* waitForStatus(thread.id, "idle")
        const latest = sessions.checkRuns(thread.id).pipe(Effect.map((runs) => runs[0]))
        assert.isUndefined(yield* latest)
        yield* sessions.runChecks(thread.id)
        assert.strictEqual((yield* latest)?.freshness, "outdated")
        writeFileSync(file, "original\n")
        assert.strictEqual((yield* latest)?.freshness, "outdated")
        writeFileSync(file, "first\n")
        git(repo, "add", "a.txt")
        writeFileSync(file, "second\n")
        writeFileSync(extra, "one")
        yield* sessions.runChecks(thread.id)
        assert.strictEqual((yield* latest)?.freshness, "current")
        writeFileSync(extra, "two")
        assert.strictEqual((yield* latest)?.freshness, "outdated")
        writeFileSync(extra, "one")
        writeFileSync(file, "third\n")
        assert.strictEqual((yield* latest)?.freshness, "outdated")
        writeFileSync(file, "second\n")
        assert.strictEqual((yield* latest)?.freshness, "current")
        git(repo, "add", "a.txt")
        assert.strictEqual((yield* latest)?.freshness, "outdated")
        yield* sessions.runChecks(thread.id)
        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          sensitivePaths: ["private.txt"],
          checks: [{ name: "lint", command: "npm run other", autoRun: true }],
        })
        assert.isTrue((yield* latest)?.suites[0]?.definitionChanged)
        writeFileSync(join(repo, "private.txt"), "fixture only")
        yield* sessions.runChecks(thread.id)
        assert.strictEqual((yield* latest)?.freshness, "unknown")
        const sql = yield* SqlClient.SqlClient
        yield* sql`UPDATE check_runs SET ended_at = NULL WHERE id = ${(yield* latest)?.id ?? ""}`
        return thread.id
      }).pipe(
        Effect.provide(
          services(home, () => [], undefined, undefined, undefined, undefined, shell.layer),
        ),
      )
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const runs = yield* sessions.checkRuns(id)
        assert.lengthOf(runs, 4)
        assert.strictEqual(runs[0]?.state, "interrupted")
        assert.strictEqual(runs[1]?.state, "completed")
        assert.strictEqual(runs[1]?.suites[0]?.result?.outcome, "passed")
      }).pipe(Effect.provide(withShell(home)))
    }),
  )

  it.live("runs each suite in a terminal of the thread and reports how it ended", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({ projectId: project.id, prompt: "hi" })
        yield* waitForStatus(thread.id, "idle")

        const none = yield* Effect.flip(sessions.runChecks(thread.id))
        assert.strictEqual(none._tag, "ChecksUnavailable")
        assert.include(none.message, "Settings, under Projects")

        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          checkScript: "npm run lint\n\nnpm run typecheck\n",
        })
        const [passed] = yield* sessions.runChecks(thread.id)
        assert.strictEqual(passed?.suite, "checks")
        assert.strictEqual(passed?.outcome, "passed")
        assert.strictEqual(passed?.command, "npm run lint && npm run typecheck")
        assert.strictEqual(passed?.exitCode, 0)
        assert.isNotNull(passed?.durationMs)

        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          checkScript: "ignored",
          checks: [
            { name: "lint", command: "npm run lint", autoRun: true },
            { name: "test", command: "npm test", autoRun: false },
          ],
        })
        const both = yield* sessions.runChecks(thread.id)
        assert.deepStrictEqual(
          both.map((result) => [result.suite, result.outcome, result.exitCode]),
          [
            ["lint", "passed", 0],
            ["test", "failed", 1],
          ],
        )
        const failed = both[1]!
        assert.include(failed.output, "expected 2, got 3")
        assert.notMatch(failed.output, /\$\s*$/)

        const one = yield* sessions.runChecks(thread.id, "lint")
        assert.deepStrictEqual(
          one.map((result) => result.suite),
          ["lint"],
        )
        const unknown = yield* Effect.flip(sessions.runChecks(thread.id, "e2e"))
        assert.include(unknown.message, 'no check suite named "e2e"')

        const runs = yield* sessions.checkRuns(thread.id)
        assert.lengthOf(runs, 3)
        assert.strictEqual(runs[0]?.trigger, "human")
        assert.strictEqual(runs[0]?.freshness, "current")
        assert.strictEqual(runs[1]?.suites[1]?.result?.outcome, "failed")
        assert.include(runs[1]?.suites[1]?.result?.output ?? "", "expected 2, got 3")
        assert.isTrue(runs[2]?.suites[0]?.definitionChanged)
        const subset = yield* sessions.runChecks(thread.id, ["test", "test"])
        assert.deepStrictEqual(
          subset.map((item) => item.suite),
          ["test"],
        )
        yield* Effect.flip(sessions.runChecks(thread.id, ["lint", "missing"]))
        assert.lengthOf(yield* sessions.checkRuns(thread.id), 4)

        const message = checksMessage(both)
        assert.include(message, "`test` failed (exit code 1): `npm test`")
        assert.include(message, "FAIL login.test.ts")
      }).pipe(Effect.provide(withShell(home)))
    }),
  )

  it.live("runs the suites marked to run after a turn that changed files, when asked to", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "start\n" })
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          autoVerify: true,
          checks: [
            { name: "lint", command: "npm run lint", autoRun: true },
            { name: "test", command: "npm test", autoRun: false },
          ],
        })
        const thread = yield* sessions.create({ projectId: project.id, prompt: "just talk" })
        yield* waitForStatus(thread.id, "idle")
        yield* sessions.sendMessage(thread.id, "now write")
        const checks = yield* eventually(
          "the checks after the turn",
          Effect.map(contents(thread.id), (snapshot) =>
            snapshot.messages.find((message) => message.content._tag === "checks"),
          ),
        )
        if (checks.content._tag !== "checks") return assert.fail("expected checks")
        assert.strictEqual(checks.content.trigger, "auto")
        const runs = yield* sessions.checkRuns(thread.id)
        assert.lengthOf(runs, 1)
        assert.strictEqual(runs[0]?.trigger, "auto")
        assert.strictEqual(
          runs[0]?.messageId,
          (yield* contents(thread.id)).messages.findLast(
            (message) => message.content._tag === "result",
          )?.id,
        )
        assert.deepStrictEqual(
          checks.content.results.map((result) => [result.suite, result.outcome]),
          [["lint", "passed"]],
        )
        const all = (yield* contents(thread.id)).messages.filter(
          (message) => message.content._tag === "checks",
        )
        assert.lengthOf(all, 1)
        yield* waitForStatus(thread.id, "idle")
        yield* sessions.sendMessage(thread.id, "next")
        yield* waitForStatus(thread.id, "idle")
        const log = yield* FakeAgentLog
        const told = (yield* Ref.get(log.prompts)).find((prompt) => prompt.endsWith("next"))
        assert.include(told, '<humanity-checks trigger="after-turn">')
        assert.include(told, "lint passed")
      }).pipe(
        Effect.provide(
          withShell(home, (prompt) =>
            prompt.endsWith("write")
              ? [
                  {
                    tool: "Write",
                    input: { file_path: join(repo, "a.txt"), content: "changed\n" },
                  },
                  { text: "done" },
                ]
              : [{ text: "ok" }],
          ),
        ),
      )
    }),
  )

  it.live("does not run again what the agent saw pass on the same files", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "start\n" })
      const write = (content: string) => ({
        tool: "Write",
        input: { file_path: join(repo, "a.txt"), content },
      })
      const check = (input: { readonly suite?: string }) => ({
        tool: "mcp__humanity__run_checks",
        input,
      })
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          autoVerify: true,
          checks: [
            { name: "lint", command: "npm run lint", autoRun: true },
            { name: "types", command: "npm run typecheck", autoRun: true },
          ],
        })
        const thread = yield* sessions.create({ projectId: project.id, prompt: "check all" })
        const ranAfter = (turn: string, count: number) =>
          eventually(
            `the runs after ${turn}`,
            Effect.map(sessions.checkRuns(thread.id), (runs) =>
              runs.length === count && runs.every((run) => run.state === "completed")
                ? runs.map((run) => [run.trigger, run.suites.map((suite) => suite.name)])
                : undefined,
            ),
          )
        const reports = Effect.map(contents(thread.id), ({ messages }) =>
          messages.flatMap(({ content }) =>
            content._tag === "checks" ? [content.results.map((result) => result.suite)] : [],
          ),
        )
        yield* waitForStatus(thread.id, "idle")

        // Only the suite the agent left out runs, and the report still covers both. A repeat of
        // the first turn's checks would be one run too many here.
        yield* sessions.sendMessage(thread.id, "check one")
        yield* waitForStatus(thread.id, "idle")
        assert.deepStrictEqual(yield* ranAfter("one check", 3), [
          ["auto", ["types"]],
          ["agent", ["lint"]],
          ["agent", ["lint", "types"]],
        ])
        yield* eventually(
          "the report",
          Effect.map(reports, (all) => (all.length > 0 ? all : undefined)),
        )
        assert.deepStrictEqual(yield* reports, [["lint", "types"]])

        yield* sessions.sendMessage(thread.id, "check then edit")
        yield* waitForStatus(thread.id, "idle")
        assert.deepStrictEqual((yield* ranAfter("a late edit", 5))[0], ["auto", ["lint", "types"]])
        const log = yield* FakeAgentLog
        const told = (yield* Ref.get(log.prompts)).find((prompt) => prompt.endsWith("edit"))
        assert.include(told, "types passed")
        assert.notInclude(told, "lint passed")
      }).pipe(
        Effect.provide(
          withShell(home, (prompt) =>
            prompt.endsWith("all")
              ? [write("one\n"), check({}), { text: "done" }]
              : prompt.endsWith("one")
                ? [write("two\n"), check({ suite: "lint" }), { text: "done" }]
                : [check({}), write("three\n"), { text: "done" }],
          ),
        ),
      )
    }),
  )

  it.live("waits for the queue, as a turn that follows would change the files", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "start\n" })
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          autoVerify: true,
          checks: [{ name: "lint", command: "npm run lint", autoRun: true }],
        })
        const thread = yield* sessions.create({
          projectId: project.id,
          prompt: "write",
          autonomy: "ask",
        })
        yield* waitForStatus(thread.id, "waiting_for_human")
        yield* sessions.sendMessage(thread.id, "only talk")
        const [asked] = (yield* contents(thread.id)).approvals
        if (asked?._tag !== "change") return assert.fail("expected a file change")
        yield* ApprovalService.use((approvals) =>
          approvals.decideChange(asked.change.id, { decision: "allow" }),
        )
        const [run] = yield* eventually(
          "the checks",
          Effect.map(sessions.checkRuns(thread.id), (runs) =>
            runs.some((each) => each.state === "completed") ? runs : undefined,
          ),
        )
        const turns = (yield* contents(thread.id)).messages.filter(
          ({ content }) => content._tag === "result",
        )
        assert.lengthOf(turns, 2)
        assert.strictEqual(run?.messageId, turns[1]?.id)
        assert.lengthOf(yield* sessions.checkRuns(thread.id), 1)
      }).pipe(
        Effect.provide(
          withShell(home, (prompt) =>
            prompt.endsWith("write")
              ? [
                  { tool: "Write", input: { file_path: join(repo, "a.txt"), content: "one\n" } },
                  { text: "done" },
                ]
              : [{ text: "ok" }],
          ),
        ),
      )
    }),
  )

  it.live("takes what passed on a compared run's files instead of running it again", () =>
    Effect.gen(function* () {
      const ran = "again.txt"
      const { home, repo } = yield* setup({
        "a.txt": "start\n",
        // The thread's own run goes to a stand-in shell, so only another run leaves the file.
        "check.mjs": `import { writeFileSync } from 'node:fs'\nwriteFileSync('${ran}', '')\n`,
      })
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          autoVerify: true,
          checks: [{ name: "unit", command: "node check.mjs", autoRun: true }],
        })
        const [first] = yield* sessions.createGroup({
          projectId: project.id,
          prompt: "write",
          runs: [
            { provider: "claude-code", model: "opus" },
            { provider: "claude-code", model: "sonnet" },
          ],
        })
        const { runs } = yield* eventually(
          "the runs to be checked",
          Effect.map(sessions.compareGroup(first!.groupId!), (comparison) =>
            comparison.runs.every((run) => run.evaluation?.state === "completed")
              ? comparison
              : undefined,
          ),
        )
        for (const run of runs) {
          assert.strictEqual(run.evaluation?.suites[0]?.comparison, "passed")
          assert.isFalse(existsSync(join(run.session.worktreePath, ran)))
        }
      }).pipe(
        Effect.provide(
          withShell(home, () => [
            { tool: "Write", input: { file_path: "a.txt", content: "changed\n" } },
            { text: "done" },
          ]),
        ),
      )
    }),
  )
})

describe("a commit or push that would carry a secret", () => {
  it.live("asks the human in Auto mode, with what was found", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "start\n" })
      writeFileSync(join(repo, "config.ts"), 'export const key = "AKIAIOSFODNN7EXAMPLE"\n')
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({ projectId: project.id, prompt: "commit" })
        yield* waitForStatus(thread.id, "waiting_for_human")
        const snapshot = yield* contents(thread.id)
        const [approval] = snapshot.approvals
        if (approval?._tag !== "confirmation") return assert.fail("expected a confirmation")
        assert.strictEqual(approval.confirmation.toolName, "Bash")
        assert.deepStrictEqual(
          approval.confirmation.secrets?.map((finding) => [finding.file, finding.kind]),
          [["config.ts", "AWS access key"]],
        )
        assert.notInclude(JSON.stringify(approval.confirmation.secrets), "AKIAIOSFODNN7EXAMPLE")
      }).pipe(
        Effect.provide(
          services(home, () => [
            { tool: "Bash", input: { command: "git add -A && git commit -m 'wip'" } },
            { text: "done" },
          ]),
        ),
      )
    }),
  )

  it.live("asks in Auto mode before a pull request pushes one", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "start\n" })
      git(repo, "checkout", "--quiet", "-b", "feat/login")
      writeFileSync(join(repo, "config.ts"), 'export const key = "AKIAIOSFODNN7EXAMPLE"\n')
      git(repo, "add", "-A")
      git(repo, "commit", "--quiet", "-m", "wip")
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({ projectId: project.id, prompt: "open it" })
        yield* waitForStatus(thread.id, "waiting_for_human")
        const [approval] = (yield* contents(thread.id)).approvals
        if (approval?._tag !== "confirmation") return assert.fail("expected a confirmation")
        assert.strictEqual(approval.confirmation.toolName, "PullRequestCreate")
        assert.deepStrictEqual(
          approval.confirmation.secrets?.map((finding) => finding.file),
          ["config.ts"],
        )
      }).pipe(
        Effect.provide(
          services(home, () => [
            { tool: "PullRequestCreate", input: { title: "Login", head: "feat/login" } },
            { text: "done" },
          ]),
        ),
      )
    }),
  )

  it.live("runs a commit with nothing secret in it without asking", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "start\n" })
      writeFileSync(join(repo, "b.txt"), "plain\n")
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({ projectId: project.id, prompt: "commit" })
        yield* waitForStatus(thread.id, "idle")
        assert.deepStrictEqual((yield* contents(thread.id)).approvals, [])
      }).pipe(
        Effect.provide(
          services(home, () => [
            { tool: "Bash", input: { command: "git commit -am 'wip'" } },
            { text: "done" },
          ]),
        ),
      )
    }),
  )
})

describe("a worktree's setup script", () => {
  it.live("tells the agent how it went with the next message, and the chat when it ends", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "start\n" })
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          setupScript: "npm test",
        })
        const thread = yield* sessions.create({ projectId: project.id, prompt: "hi" })
        yield* waitForStatus(thread.id, "idle")
        yield* sessions.setupWorktree(thread.id)
        const notice = yield* eventually(
          "the setup notice",
          Effect.map(contents(thread.id), (snapshot) =>
            snapshot.messages.find(
              (message) =>
                message.content._tag === "notice" && message.content.text.includes("setup script"),
            ),
          ),
        )
        if (notice.content._tag !== "notice") return assert.fail("expected a notice")
        assert.include(notice.content.text, "failed with exit code 1")
        yield* sessions.sendMessage(thread.id, "carry on")
        yield* waitForStatus(thread.id, "idle")
        yield* sessions.sendMessage(thread.id, "and again")
        yield* waitForStatus(thread.id, "idle")
        const prompts = yield* Ref.get(log.prompts)
        const told = prompts.find((prompt) => prompt.includes("carry on"))
        assert.include(told, '<humanity-setup status="failed" exit-code="1">')
        assert.include(told, "expected 2, got 3")
        assert.notInclude(prompts.at(-1), "humanity-setup")
      }).pipe(Effect.provide(withShell(home, () => [{ text: "ok" }])))
    }),
  )
})
