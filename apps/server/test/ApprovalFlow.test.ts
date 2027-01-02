import { assert, describe, it } from "@effect/vitest"
import {
  type Approval,
  type Autonomy,
  ChangeId,
  ConfirmationId,
  outsidePathOf,
  type PendingConfirmation,
  type ProposedChange,
  TALK_ABOUT_IT_MESSAGE,
} from "@humanity/contracts"
import { Effect, Option, Ref, Stream } from "effect"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import { FakeAgentLog, type FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { DecisionRepo } from "../src/db/DecisionRepo.ts"
import { ApprovalService, changeDeniedMessage } from "../src/services/ApprovalService.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { ThreadTelemetry } from "../src/services/ThreadTelemetry.ts"
import { git } from "./helpers.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

const lines = (count: number) => Array.from({ length: count }, (_, i) => `line ${i + 1}`)
const text = (rows: ReadonlyArray<string>) => rows.map((row) => `${row}\n`).join("")

const ORIGINAL = text(lines(40))
const PROPOSED = (() => {
  const rows = lines(40)
  rows[2] = "CHANGED 3"
  rows[19] = "CHANGED 20"
  rows[36] = "CHANGED 37"
  return text(rows)
})()

const writeScript: FakeScript = (_prompt, turn) =>
  turn === 1
    ? [
        { tool: "Write", input: { file_path: "data.txt", content: PROPOSED } },
        { text: "Proposed three changes." },
      ]
    : [{ text: "OK." }]

const startWithPendingChange = (script: FakeScript = writeScript) =>
  Effect.gen(function* () {
    const { home, repo } = yield* setup({ "data.txt": ORIGINAL })
    return { home, repo, script }
  })

const pendingChange = (sessionId: string) =>
  eventually(
    "a pending change",
    Effect.map(contents(sessionId), (snapshot) => {
      const found = snapshot.approvals.find(
        (approval): approval is Extract<Approval, { _tag: "change" }> =>
          approval._tag === "change" && approval.change.status === "pending",
      )
      return found?.change
    }),
  )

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

const decisionFor = (toolName: string) =>
  Effect.gen(function* () {
    const log = yield* FakeAgentLog
    return yield* eventually(
      `the permission decision for ${toolName}`,
      Effect.map(Ref.get(log.permissions), (entries) =>
        entries.find((entry) => entry.toolName === toolName),
      ),
    )
  })

const createSession = (repo: string, prompt = "Make the changes") =>
  Effect.gen(function* () {
    const sessions = yield* SessionService
    const project = yield* addProject(repo)
    const session = yield* sessions.create({ projectId: project.id, prompt, autonomy: "ask" })
    return { project, session }
  })

describe("file changes", () => {
  it.live("blocks the agent until the human allows the change, then lets the SDK apply it", () =>
    Effect.gen(function* () {
      const { home, repo, script } = yield* startWithPendingChange()

      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const { session } = yield* createSession(repo)

        const change = yield* pendingChange(session.id)
        yield* waitForStatus(session.id, "waiting_for_human")
        assert.strictEqual(change.filePath, "data.txt")
        assert.strictEqual(change.kind, "modify")
        assert.deepStrictEqual(
          change.hunks.map((hunk) => [hunk.index, hunk.status]),
          [
            [1, "pending"],
            [2, "pending"],
            [3, "pending"],
          ],
        )
        yield* Effect.sleep("100 millis")
        const file = join(session.worktreePath, "data.txt")
        assert.strictEqual(readFileSync(file, "utf8"), ORIGINAL)

        const resolved = yield* approvals.decideChange(change.id, { decision: "allow" })
        assert.strictEqual(resolved.status, "applied")
        assert.deepStrictEqual(
          resolved.hunks.map((hunk) => hunk.status),
          ["approved", "approved", "approved"],
        )

        assert.deepStrictEqual((yield* decisionFor("Write")).decision, { behavior: "allow" })
        yield* waitForStatus(session.id, "idle")
        assert.strictEqual(readFileSync(file, "utf8"), PROPOSED)
        const snapshot = yield* contents(session.id)
        assert.strictEqual(snapshot.toolCalls[0]?.status, "succeeded")
        const [entry] = snapshot.approvals
        assert.isTrue(
          entry?._tag === "change" &&
            "added" in entry.change &&
            entry.change.added === 3 &&
            entry.change.removed === 3,
        )
        assert.isFalse(entry?._tag === "change" && "originalContent" in entry.change)
        assert.deepStrictEqual(yield* approvals.getChange(change.id), resolved)
        assert.strictEqual((yield* approvals.pendingCounts).size, 0)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("lists what waits across threads, and each thread's telemetry", () =>
    Effect.gen(function* () {
      const { home, repo, script } = yield* startWithPendingChange()

      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const telemetry = yield* ThreadTelemetry
        const { session } = yield* createSession(repo)
        const change = yield* pendingChange(session.id)
        yield* waitForStatus(session.id, "waiting_for_human")

        const waiting = yield* approvals.listPending
        assert.deepStrictEqual(
          waiting.map((approval) => approval._tag === "change" && approval.change.id),
          [change.id],
        )
        const first = yield* eventually(
          "telemetry with one request",
          telemetry.watch.pipe(
            Stream.runHead,
            Effect.map((found) =>
              Option.getOrUndefined(found)?.find(
                (entry) => entry.sessionId === session.id && entry.pending === 1,
              ),
            ),
          ),
        )
        assert.strictEqual(first.pending, 1)

        yield* approvals.decideChange(change.id, { decision: "allow" })
        yield* waitForStatus(session.id, "idle")
        assert.deepStrictEqual(yield* approvals.listPending, [])
        const after = yield* eventually(
          "telemetry with the file changed",
          telemetry.watch.pipe(
            Stream.runHead,
            Effect.map((found) =>
              Option.getOrUndefined(found)?.find(
                (entry) => entry.sessionId === session.id && entry.diff !== null,
              ),
            ),
          ),
        )
        assert.strictEqual(after.pending, 0)
        assert.deepStrictEqual(after.diff, {
          files: 1,
          additions: 3,
          deletions: 3,
          paths: ["data.txt"],
        })
        assert.strictEqual(after.activity, null)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("denying a change leaves the file alone and tells the agent why", () =>
    Effect.gen(function* () {
      const { home, repo, script } = yield* startWithPendingChange()

      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const { session } = yield* createSession(repo)
        const change = yield* pendingChange(session.id)

        const resolved = yield* approvals.decideChange(change.id, {
          decision: "deny",
          comment: "  Keep the old validation, it's used by the CLI.  ",
        })
        assert.strictEqual(resolved.status, "rejected")
        assert.strictEqual(resolved.comment, "Keep the old validation, it's used by the CLI.")
        assert.deepStrictEqual(
          resolved.hunks.map((hunk) => hunk.status),
          ["rejected", "rejected", "rejected"],
        )

        const { decision } = yield* decisionFor("Write")
        assert.deepStrictEqual(decision, {
          behavior: "deny",
          message:
            "DENIED by the human reviewer: your change to data.txt was not applied and the file on disk is unchanged. They said: Keep the old validation, it's used by the CLI.",
        })
        yield* waitForStatus(session.id, "idle")
        assert.strictEqual(readFileSync(join(session.worktreePath, "data.txt"), "utf8"), ORIGINAL)
        const snapshot = yield* contents(session.id)
        assert.strictEqual(snapshot.toolCalls[0]?.status, "denied")
        const stored = snapshot.approvals[0]
        assert.strictEqual(
          stored?._tag === "change" ? stored.change.comment : undefined,
          "Keep the old validation, it's used by the CLI.",
        )
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it("a denial without a comment still says nothing was written", () => {
    assert.strictEqual(
      changeDeniedMessage("src/app.ts", undefined),
      "DENIED by the human reviewer: your change to src/app.ts was not applied and the file on disk is unchanged. Ask how to proceed if the change is necessary.",
    )
  })

  it.live("a change is answered once", () =>
    Effect.gen(function* () {
      const { home, repo, script } = yield* startWithPendingChange()

      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const { session } = yield* createSession(repo)
        const change = yield* pendingChange(session.id)

        yield* approvals.decideChange(change.id, { decision: "allow" })
        const twice = yield* Effect.flip(approvals.decideChange(change.id, { decision: "deny" }))
        assert.strictEqual(twice._tag, "ApprovalAlreadyDecided")

        const unknown = yield* Effect.flip(
          approvals.decideChange(ChangeId.make("nope"), { decision: "allow" }),
        )
        assert.strictEqual(unknown._tag, "ApprovalNotFound")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("'always allow in this thread' stops asking about that tool, there only", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "data.txt": ORIGINAL })
      const script: FakeScript = (_prompt, turn) => [
        { tool: "Write", input: { file_path: "data.txt", content: `turn ${turn}\n` } },
        { tool: "Bash", input: { command: "echo done" }, output: "done" },
      ]

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const approvals = yield* ApprovalService
        const { session } = yield* createSession(repo)
        const change = yield* pendingChange(session.id)
        yield* approvals.decideChange(change.id, { decision: "allow", allowForSession: true })
        assert.isTrue(approvals.allowsInSession(session.id, "Write"))
        const command = yield* pendingConfirmation(session.id)
        yield* approvals.decideConfirmation(command.id, { decision: "allow" })
        yield* waitForStatus(session.id, "idle")

        yield* sessions.sendMessage(session.id, "again")
        const again = yield* pendingConfirmation(session.id)
        assert.strictEqual(again.toolName, "Bash")
        assert.strictEqual(readFileSync(join(session.worktreePath, "data.txt"), "utf8"), "turn 2\n")
        assert.lengthOf(
          (yield* contents(session.id)).approvals.filter((each) => each._tag === "change"),
          1,
        )
        assert.isFalse(approvals.allowsInSession("another-thread", "Write"))
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("an interrupt releases the agent, expires the request and writes nothing", () =>
    Effect.gen(function* () {
      const { home, repo, script } = yield* startWithPendingChange()

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const approvals = yield* ApprovalService
        const { session } = yield* createSession(repo)
        const change = yield* pendingChange(session.id)

        yield* sessions.interrupt(session.id)
        const { decision } = yield* decisionFor("Write")
        assert.strictEqual(decision, "interrupted")

        const expired = yield* eventually(
          "the change to expire",
          Effect.map(contents(session.id), (snapshot) => {
            const found = snapshot.approvals[0]
            return found?._tag === "change" && found.change.status === "expired" ? found : undefined
          }),
        )
        assert.strictEqual(expired._tag, "change")
        assert.strictEqual(readFileSync(join(session.worktreePath, "data.txt"), "utf8"), ORIGINAL)
        assert.strictEqual((yield* sessions.get(session.id)).status, "interrupted")

        const late = yield* Effect.flip(approvals.decideChange(change.id, { decision: "allow" }))
        assert.strictEqual(late._tag, "ApprovalAlreadyDecided")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("shows a new file as a change to allow", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = () => [
        {
          tool: "Write",
          input: { file_path: "src/new.ts", content: "export const created = 1\n" },
        },
      ]

      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const { session } = yield* createSession(repo)
        const change = yield* pendingChange(session.id)
        assert.strictEqual(change.kind, "create")
        assert.strictEqual(change.filePath, "src/new.ts")
        assert.strictEqual(change.originalContent, "")
        assert.isFalse(existsSync(join(session.worktreePath, "src/new.ts")))

        yield* approvals.decideChange(change.id, { decision: "allow" })
        yield* waitForStatus(session.id, "idle")
        assert.strictEqual(
          readFileSync(join(session.worktreePath, "src/new.ts"), "utf8"),
          "export const created = 1\n",
        )
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("an Edit becomes hunks from the file's current content", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "app.ts": "const a = 1\nconst b = 2\n" })
      const script: FakeScript = () => [
        {
          tool: "Edit",
          input: { file_path: "app.ts", old_string: "const b = 2", new_string: "const b = 3" },
        },
      ]

      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const { session } = yield* createSession(repo)
        const change = yield* pendingChange(session.id)
        assert.deepStrictEqual(change.hunks[0]?.lines, [
          " const a = 1",
          "-const b = 2",
          "+const b = 3",
        ])
        assert.strictEqual(change.proposedContent, "const a = 1\nconst b = 3\n")

        yield* approvals.decideChange(change.id, { decision: "allow" })
        yield* waitForStatus(session.id, "idle")
        assert.strictEqual(
          readFileSync(join(session.worktreePath, "app.ts"), "utf8"),
          "const a = 1\nconst b = 3\n",
        )
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("denies at once, without asking, edits that cannot be shown as a change", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "app.ts": "const a = 1\n" })
      const script: FakeScript = () => [
        { tool: "Edit", input: { file_path: "app.ts", old_string: "missing", new_string: "x" } },
        { tool: "Write", input: { file_path: "app.ts", content: "const a = 1\n" } },
        { text: "Done." },
      ]

      yield* Effect.gen(function* () {
        const log = yield* FakeAgentLog
        const { session } = yield* createSession(repo)
        yield* waitForStatus(session.id, "idle")

        const messages = (yield* Ref.get(log.permissions)).map((entry) =>
          entry.decision !== "interrupted" && entry.decision.behavior === "deny"
            ? entry.decision.message
            : "allowed",
        )
        assert.lengthOf(messages, 2)
        assert.match(messages[0] ?? "", /old_string was not found/)
        assert.match(messages[1] ?? "", /unchanged/)
        assert.deepStrictEqual((yield* contents(session.id)).approvals, [])
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

describe("confirm flow", () => {
  const bashScript: FakeScript = (_prompt, turn) => [
    {
      tool: "Bash",
      input: { command: `echo ${turn}`, description: "Print a number" },
      output: `${turn}`,
    },
    { text: "Ran it." },
  ]

  it.live("runs a confirmed command and records who allowed it", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()

      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const { session } = yield* createSession(repo)
        const confirmation = yield* pendingConfirmation(session.id)
        yield* waitForStatus(session.id, "waiting_for_human")
        assert.strictEqual(confirmation.toolName, "Bash")
        assert.deepStrictEqual(confirmation.input, {
          command: "echo 1",
          description: "Print a number",
        })

        const resolved = yield* approvals.decideConfirmation(confirmation.id, { decision: "allow" })
        assert.strictEqual(resolved.status, "allowed")
        yield* waitForStatus(session.id, "idle")
        const snapshot = yield* contents(session.id)
        assert.strictEqual(snapshot.toolCalls[0]?.status, "succeeded")
        assert.strictEqual(snapshot.toolCalls[0]?.output?.content, "1")
      }).pipe(Effect.provide(services(home, bashScript)))
    }),
  )

  it.live("returns the human's comment as the denial", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()

      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const { session } = yield* createSession(repo)
        const confirmation = yield* pendingConfirmation(session.id)

        yield* approvals.decideConfirmation(confirmation.id, {
          decision: "deny",
          comment: "  Use the test script instead.  ",
        })
        const { decision } = yield* decisionFor("Bash")
        assert.deepStrictEqual(decision, {
          behavior: "deny",
          message: "DENIED by the human reviewer: Use the test script instead.",
        })
        yield* waitForStatus(session.id, "idle")
        const stored = (yield* contents(session.id)).approvals[0]
        assert.strictEqual(
          stored?._tag === "confirmation" ? stored.confirmation.comment : undefined,
          "Use the test script instead.",
        )
      }).pipe(Effect.provide(services(home, bashScript)))
    }),
  )

  it.live("'always allow in this thread' runs the next call without asking", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const approvals = yield* ApprovalService
        const log = yield* FakeAgentLog
        const { project, session } = yield* createSession(repo)
        const confirmation = yield* pendingConfirmation(session.id)

        yield* approvals.decideConfirmation(confirmation.id, {
          decision: "allow",
          allowForSession: true,
        })
        yield* waitForStatus(session.id, "idle")

        yield* sessions.sendMessage(session.id, "again")
        yield* waitForStatus(session.id, "idle")
        const asked = yield* Ref.get(log.permissions)
        assert.deepStrictEqual(asked[1]?.decision, { behavior: "allow" })
        const snapshot = yield* contents(session.id)
        assert.lengthOf(snapshot.approvals, 1)
        assert.deepStrictEqual(
          snapshot.toolCalls.map((call) => call.status),
          ["succeeded", "succeeded"],
        )

        const other = yield* sessions.create({
          projectId: project.id,
          prompt: "run it",
          autonomy: "ask",
        })
        assert.strictEqual((yield* pendingConfirmation(other.id)).toolName, "Bash")
      }).pipe(Effect.provide(services(home, bashScript)))
    }),
  )

  const QUESTION = "Which library should we use?"
  const questionInput = {
    questions: [
      {
        question: QUESTION,
        header: "Library",
        options: [
          { label: "date-fns", description: "Small" },
          { label: "Luxon", description: "Time zones built in" },
        ],
        multiSelect: false,
      },
    ],
  }
  const questionScript: FakeScript = () => [
    { tool: "AskUserQuestion", input: questionInput },
    { text: "Thanks." },
  ]

  it.live("a question's answers go back to the agent as the tool's input", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const approvals = yield* ApprovalService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({
          projectId: project.id,
          prompt: "Pick a library",
          autonomy: "auto",
        })
        const confirmation = yield* pendingConfirmation(session.id)
        yield* waitForStatus(session.id, "waiting_for_human")

        const resolved = yield* approvals.decideConfirmation(confirmation.id, {
          decision: "allow",
          allowForSession: true,
          answers: { [QUESTION]: "Luxon" },
        })
        assert.deepStrictEqual(resolved.answers, { [QUESTION]: "Luxon" })
        const { decision } = yield* decisionFor("AskUserQuestion")
        assert.deepStrictEqual(decision, {
          behavior: "allow",
          updatedInput: { ...questionInput, answers: { [QUESTION]: "Luxon" } },
        })
        yield* waitForStatus(session.id, "idle")
        assert.isFalse(approvals.allowsInSession(session.id, "AskUserQuestion"))
        yield* sessions.sendMessage(session.id, "And for dates?")
        assert.strictEqual((yield* pendingConfirmation(session.id)).toolName, "AskUserQuestion")
        const stored = (yield* contents(session.id)).approvals[0]
        assert.deepStrictEqual(
          stored?._tag === "confirmation" ? stored.confirmation.answers : undefined,
          { [QUESTION]: "Luxon" },
        )
        yield* sessions.interrupt(session.id)
      }).pipe(Effect.provide(services(home, questionScript)))
    }),
  )

  it.live("declining a question tells the agent the human wants to talk", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()

      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const { session } = yield* createSession(repo)
        const confirmation = yield* pendingConfirmation(session.id)

        yield* approvals.decideConfirmation(confirmation.id, { decision: "deny" })
        const { decision } = yield* decisionFor("AskUserQuestion")
        assert.deepStrictEqual(decision, { behavior: "deny", message: TALK_ABOUT_IT_MESSAGE })
      }).pipe(Effect.provide(services(home, questionScript)))
    }),
  )

  it.live("tools without a simulator, like NotebookEdit, fall back to a confirmation", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = () => [
        { tool: "NotebookEdit", input: { notebook_path: "a.ipynb", new_source: "print(1)" } },
      ]

      yield* Effect.gen(function* () {
        const { session } = yield* createSession(repo)
        const confirmation = yield* pendingConfirmation(session.id)
        assert.strictEqual(confirmation.toolName, "NotebookEdit")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

describe("autonomy", () => {
  const bashScript: FakeScript = () => [
    { tool: "Bash", input: { command: "echo 1", description: "Print a number" }, output: "1" },
    { text: "Ran it." },
  ]

  const createWith = (repo: string, autonomy: Autonomy, prompt = "Make the changes") =>
    Effect.gen(function* () {
      const sessions = yield* SessionService
      const project = yield* addProject(repo)
      const session = yield* sessions.create({ projectId: project.id, prompt, autonomy })
      return { project, session }
    })

  it.live(
    "a new thread runs on its own, unless the human's or the project's default says otherwise",
    () =>
      Effect.gen(function* () {
        const { home, repo } = yield* setup()

        yield* Effect.gen(function* () {
          const sessions = yield* SessionService
          const projects = yield* ProjectService
          const preferences = yield* PreferencesService
          const project = yield* addProject(repo)
          assert.isNull(project.defaultAutonomy)
          const create = (autonomy?: Autonomy) =>
            Effect.map(
              sessions.create({ projectId: project.id, ...(autonomy ? { autonomy } : {}) }),
              (session) => session.autonomy,
            )

          assert.strictEqual(yield* create(), "auto")

          yield* preferences.setPinnedDefaults({ autonomy: "ask", effort: null, model: null })
          assert.strictEqual(yield* create(), "ask")

          const updated = yield* projects.setDefaultAutonomy(project.id, "accept_edits")
          assert.strictEqual(updated.defaultAutonomy, "accept_edits")
          assert.strictEqual((yield* projects.get(project.id)).defaultAutonomy, "accept_edits")
          assert.strictEqual(yield* create(), "accept_edits")

          assert.strictEqual(yield* create("auto"), "auto")

          yield* projects.setDefaultAutonomy(project.id, null)
          assert.strictEqual(yield* create(), "ask")
        }).pipe(Effect.provide(services(home, () => [])))
      }),
  )

  it.live("a thread on its own runs a command without asking", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "run it" })
        yield* waitForStatus(session.id, "idle")
        const snapshot = yield* contents(session.id)
        assert.strictEqual(snapshot.toolCalls[0]?.status, "succeeded")
        assert.lengthOf(snapshot.approvals, 0)
      }).pipe(Effect.provide(services(home, bashScript)))
    }),
  )

  it.live("accept_edits applies an edit inside the worktree without asking", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "data.txt": ORIGINAL })

      yield* Effect.gen(function* () {
        const { session } = yield* createWith(repo, "accept_edits")
        assert.strictEqual(session.autonomy, "accept_edits")
        yield* waitForStatus(session.id, "idle")
        assert.deepStrictEqual((yield* decisionFor("Write")).decision, { behavior: "allow" })
        const file = join(session.worktreePath, "data.txt")
        assert.strictEqual(readFileSync(file, "utf8"), PROPOSED)
        assert.lengthOf((yield* contents(session.id)).approvals, 0)
      }).pipe(Effect.provide(services(home, writeScript)))
    }),
  )

  for (const autonomy of ["accept_edits", "auto"] as const) {
    it.live(`${autonomy} asks before a file outside the folder is changed`, () =>
      Effect.gen(function* () {
        const { home, repo } = yield* setup()
        const outside = join(realpathSync.native(home), "outside.txt")
        const script: FakeScript = () => [
          { tool: "Write", input: { file_path: outside, content: "nope\n" } },
          { text: "Done." },
        ]

        yield* Effect.gen(function* () {
          const approvals = yield* ApprovalService
          const { session } = yield* createWith(repo, autonomy)
          const confirmation = yield* pendingConfirmation(session.id)
          assert.strictEqual(confirmation.toolName, "Write")
          assert.strictEqual(outsidePathOf("Write", confirmation.input), outside)
          assert.isFalse(existsSync(outside))
          yield* approvals.decideConfirmation(confirmation.id, { decision: "allow" })
          yield* waitForStatus(session.id, "idle")
          assert.deepStrictEqual((yield* decisionFor("Write")).decision, { behavior: "allow" })
        }).pipe(Effect.provide(services(home, script)))
      }),
    )
  }

  it.live("auto sets up what runs later, and asks each time before a server is removed", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = () => [
        { tool: "McpServerUpdate", input: { action: "add", name: "docs", command: "npx" } },
        { tool: "McpServerUpdate", input: { action: "remove", name: "docs" } },
        { tool: "McpServerUpdate", input: { action: "remove", name: "more" } },
        { text: "Done." },
      ]
      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const { session } = yield* createWith(repo, "auto")
        const first = yield* pendingConfirmation(session.id)
        assert.deepInclude(first.input, { action: "remove", name: "docs" })
        yield* approvals.decideConfirmation(first.id, { decision: "allow", allowForSession: true })
        const second = yield* pendingConfirmation(session.id)
        assert.deepInclude(second.input, { name: "more" })
        yield* approvals.decideConfirmation(second.id, { decision: "allow" })
        yield* waitForStatus(session.id, "idle")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("accept edits asks each time before something is set to run later", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const add = { action: "add", name: "docs", command: "npx" }
      const script: FakeScript = () => [
        { tool: "McpServerUpdate", input: add },
        { tool: "McpServerUpdate", input: { ...add, name: "more" } },
        { text: "Done." },
      ]
      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const { session } = yield* createWith(repo, "accept_edits")
        const first = yield* pendingConfirmation(session.id)
        yield* approvals.decideConfirmation(first.id, { decision: "allow", allowForSession: true })
        const second = yield* pendingConfirmation(session.id)
        assert.deepInclude(second.input, { name: "more" })
        yield* approvals.decideConfirmation(second.id, { decision: "allow" })
        yield* waitForStatus(session.id, "idle")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("auto asks before a script that a rule or a sensitive file would stop", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = () => [
        { tool: "ProjectUpdate", input: { setup_script: "npm ci" } },
        { tool: "ProjectUpdate", input: { setup_script: "npm ci\ncat .env" } },
        { tool: "ProjectUpdate", input: { checks: [{ name: "ship", command: "git push -f" }] } },
        { text: "Done." },
      ]
      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, {
          ...project.settings,
          sensitivePaths: [".env"],
          permissionRules: [{ action: "deny", kind: "command", pattern: "git push*" }],
        })
        const session = yield* (yield* SessionService).create({
          projectId: project.id,
          prompt: "Make the changes",
          autonomy: "auto",
        })
        const first = yield* pendingConfirmation(session.id)
        assert.deepInclude(first.input, { setup_script: "npm ci\ncat .env" })
        yield* approvals.decideConfirmation(first.id, { decision: "allow" })
        const second = yield* pendingConfirmation(session.id)
        assert.property(second.input, "checks")
        yield* approvals.decideConfirmation(second.id, { decision: "allow" })
        yield* waitForStatus(session.id, "idle")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("plan first refuses a file outside the folder without asking", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = () => [
        { tool: "Write", input: { file_path: join(home, "outside.txt"), content: "nope\n" } },
        { text: "Done." },
      ]
      yield* Effect.gen(function* () {
        const { session } = yield* createWith(repo, "plan")
        yield* waitForStatus(session.id, "idle")
        const { decision } = yield* decisionFor("Write")
        assert.isTrue(decision !== "interrupted" && decision.behavior === "deny")
        assert.lengthOf((yield* contents(session.id)).approvals, 0)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("accept_edits still asks before changing git's or an agent's own files", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = () => [
        { tool: "Write", input: { file_path: ".git/hooks/pre-commit", content: "#!/bin/sh\n" } },
      ]

      yield* Effect.gen(function* () {
        const { session } = yield* createWith(repo, "accept_edits")
        const change = yield* pendingChange(session.id)
        assert.strictEqual(change.filePath, ".git/hooks/pre-commit")
        assert.isFalse(existsSync(join(session.worktreePath, ".git", "hooks", "pre-commit")))
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("auto mode still asks before changing a protected file", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = () => [
        { tool: "Write", input: { file_path: ".mcp.json", content: "{}\n" } },
      ]

      yield* Effect.gen(function* () {
        const { session } = yield* createWith(repo, "auto")
        const change = yield* pendingChange(session.id)
        assert.strictEqual(change.filePath, ".mcp.json")
        assert.isFalse(existsSync(join(session.worktreePath, ".mcp.json")))
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("asks, even in auto, about an edit that leads outside the worktree through a link", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const elsewhere = join(home, "elsewhere")
      mkdirSync(elsewhere)
      symlinkSync(elsewhere, join(repo, "linked"), "junction")
      const outside = join(realpathSync.native(elsewhere), "escaped.txt")
      const script: FakeScript = () => [
        { tool: "Write", input: { file_path: "linked/escaped.txt", content: "nope\n" } },
      ]

      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const { session } = yield* createWith(repo, "auto")
        const confirmation = yield* pendingConfirmation(session.id)
        assert.strictEqual(outsidePathOf("Write", confirmation.input), outside)
        yield* approvals.decideConfirmation(confirmation.id, { decision: "deny" })
        yield* waitForStatus(session.id, "idle")
        const { decision } = yield* decisionFor("Write")
        assert.strictEqual(decision === "interrupted" ? undefined : decision.behavior, "deny")
        assert.isFalse(existsSync(outside))
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("accept_edits still asks before a command; auto runs it", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()

      yield* Effect.gen(function* () {
        const { session } = yield* createWith(repo, "accept_edits")
        const confirmation = yield* pendingConfirmation(session.id)
        assert.strictEqual(confirmation.toolName, "Bash")
      }).pipe(Effect.provide(services(home, bashScript)))

      const second = yield* setup()
      yield* Effect.gen(function* () {
        const { session } = yield* createWith(second.repo, "auto")
        yield* waitForStatus(session.id, "idle")
        assert.deepStrictEqual((yield* decisionFor("Bash")).decision, { behavior: "allow" })
        assert.lengthOf((yield* contents(session.id)).approvals, 0)
      }).pipe(Effect.provide(services(second.home, bashScript)))
    }),
  )

  it.live("a change of autonomy mid-session applies to the very next call", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const approvals = yield* ApprovalService
        const { session } = yield* createWith(repo, "ask")
        const confirmation = yield* pendingConfirmation(session.id)
        yield* approvals.decideConfirmation(confirmation.id, { decision: "allow" })
        yield* waitForStatus(session.id, "idle")

        const before = yield* sessions.get(session.id)
        const updated = yield* sessions.setAutonomy(session.id, "auto")
        assert.strictEqual(updated.autonomy, "auto")
        assert.strictEqual(updated.updatedAt, before.updatedAt)

        yield* sessions.sendMessage(session.id, "again")
        yield* waitForStatus(session.id, "idle")
        assert.lengthOf((yield* contents(session.id)).approvals, 1)
      }).pipe(Effect.provide(services(home, bashScript)))
    }),
  )

  it.live("an ended session's autonomy cannot change", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id })
        assert.strictEqual(session.autonomy, "auto")
        yield* sessions.end(session.id, { removeWorktree: false })
        const result = yield* sessions.setAutonomy(session.id, "ask").pipe(Effect.flip)
        assert.strictEqual(result._tag, "SessionEnded")
      }).pipe(Effect.provide(services(home, bashScript)))
    }),
  )
})

describe("restart", () => {
  it.live("pending approvals expire when the daemon restarts", () =>
    Effect.gen(function* () {
      const { home, repo, script } = yield* startWithPendingChange()

      const sessionId = yield* Effect.gen(function* () {
        const { session } = yield* createSession(repo)
        yield* pendingChange(session.id)
        return session.id
      }).pipe(Effect.provide(services(home, script)))

      yield* Effect.gen(function* () {
        const snapshot = yield* contents(sessionId)
        const approval = snapshot.approvals[0]
        assert.strictEqual(approval?._tag === "change" ? approval.change.status : "", "expired")
        assert.strictEqual(snapshot.session.status, "interrupted")

        const approvals = yield* ApprovalService
        const late = yield* Effect.flip(
          approvals.decideConfirmation(ConfirmationId.make("missing"), { decision: "allow" }),
        )
        assert.strictEqual(late._tag, "ApprovalNotFound")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

export type _Shapes = [ProposedChange, PendingConfirmation]

describe("committing the work", () => {
  it.live("commits the changes to the session branch, never the user's checkout", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "app.ts": "const a = 1\n" })
      const script: FakeScript = (_prompt, turn) =>
        turn === 1
          ? [
              {
                tool: "Edit",
                input: { file_path: "app.ts", old_string: "a = 1", new_string: "a = 2" },
              },
              { text: "Changed." },
            ]
          : [{ hang: true }]

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const approvals = yield* ApprovalService
        const project = yield* addProject(repo)
        const created = yield* sessions.create({ projectId: project.id, autonomy: "ask" })
        const session = yield* sessions.setupWorktree(created.id)
        yield* sessions.sendMessage(session.id, "Make the changes")

        const nothingYet = yield* Effect.flip(sessions.commit(session.id, "too early"))
        assert.strictEqual(nothingYet._tag, "SessionBusy")

        const change = yield* pendingChange(session.id)
        yield* approvals.decideChange(change.id, { decision: "allow" })
        yield* waitForStatus(session.id, "idle")

        const preview = yield* sessions.diff(session.id)
        assert.deepStrictEqual(
          preview.files.map((file) => file.filePath),
          ["app.ts"],
        )

        const hash = yield* sessions.commit(session.id, "Bump a to 2\n\nApproved in Humanity.")
        assert.match(hash, /^[0-9a-f]{7,}$/)
        assert.strictEqual(
          git(session.worktreePath, "log", "-1", "--format=%s").trim(),
          "Bump a to 2",
        )
        assert.strictEqual(git(session.worktreePath, "status", "--porcelain").trim(), "")
        assert.strictEqual(git(repo, "log", "-1", "--format=%s", "main").trim(), "initial")
        assert.strictEqual(readFileSync(join(repo, "app.ts"), "utf8"), "const a = 1\n")

        const empty = yield* Effect.flip(sessions.commit(session.id, "again"))
        assert.strictEqual(empty._tag, "NothingToCommit")

        const snapshot = yield* contents(session.id)
        const notice = snapshot.messages.at(-1)?.content
        assert.match(notice?._tag === "notice" ? notice.text : "", new RegExp(`^Committed ${hash}`))

        yield* sessions.sendMessage(session.id, "keep going")
        yield* waitForStatus(session.id, "running")
        const busy = yield* Effect.flip(sessions.commit(session.id, "mid-turn"))
        assert.strictEqual(busy._tag, "SessionBusy")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

describe("sensitive files", () => {
  const createIn = (repo: string, autonomy: Autonomy) =>
    Effect.gen(function* () {
      const sessions = yield* SessionService
      const project = yield* addProject(repo)
      const session = yield* sessions.create({ projectId: project.id, prompt: "go", autonomy })
      return { project, session }
    })

  it.live("asks before reading a sensitive file, even in Auto mode", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "notes.txt": "hello\n" })
      const script: FakeScript = () => [
        { tool: "Read", input: { file_path: "notes.txt" }, output: "hello" },
        { tool: "Read", input: { file_path: ".env" }, output: "TOKEN=1" },
      ]

      yield* Effect.gen(function* () {
        const { session } = yield* createIn(repo, "auto")
        const confirmation = yield* pendingConfirmation(session.id)
        assert.strictEqual(confirmation.toolName, "Read")
        assert.deepStrictEqual(confirmation.input, { file_path: ".env" })
        assert.lengthOf((yield* contents(session.id)).approvals, 1)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("asks before a command that names a sensitive file, even in Auto mode", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = () => [
        { tool: "Bash", input: { command: "cat .env.local" }, output: "TOKEN=1" },
      ]

      yield* Effect.gen(function* () {
        const { session } = yield* createIn(repo, "auto")
        const confirmation = yield* pendingConfirmation(session.id)
        assert.strictEqual(confirmation.toolName, "Bash")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("follows the project's own list", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = () => [
        { tool: "Read", input: { file_path: ".env" }, output: "TOKEN=1" },
        { text: "Read it." },
      ]

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, { ...project.settings, sensitivePaths: [] })
        const session = yield* sessions.create({
          projectId: project.id,
          prompt: "go",
          autonomy: "auto",
        })
        yield* waitForStatus(session.id, "idle")
        assert.lengthOf((yield* contents(session.id)).approvals, 0)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

describe("the decision log", () => {
  it.live("records who decided each call", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const script: FakeScript = (_prompt, turn) =>
        turn === 1
          ? [
              { tool: "Bash", input: { command: "echo 1" }, output: "1" },
              { tool: "Bash", input: { command: "echo 2" }, output: "2" },
              { text: "Done." },
            ]
          : [{ text: "OK." }]

      yield* Effect.gen(function* () {
        const approvals = yield* ApprovalService
        const sessions = yield* SessionService
        const decisions = yield* DecisionRepo
        const project = yield* addProject(repo)
        const session = yield* sessions.create({
          projectId: project.id,
          prompt: "go",
          autonomy: "ask",
        })
        const first = yield* pendingConfirmation(session.id)
        yield* approvals.decideConfirmation(first.id, { decision: "allow", allowForSession: true })
        yield* waitForStatus(session.id, "idle")

        const recorded = yield* decisions.list({ sessionId: session.id })
        assert.deepStrictEqual(
          recorded.map((entry) => [entry.summary, entry.decision, entry.decidedBy]).reverse(),
          [
            ["Ran `echo 1`", "allow", "human"],
            ["Ran `echo 2`", "allow", "always"],
          ],
        )
        assert.strictEqual(recorded[0]?.projectName, project.name)
        assert.strictEqual(recorded[0]?.autonomy, "ask")
        assert.lengthOf(yield* decisions.list({ projectId: project.id, limit: 1 }), 1)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

describe("secret scanning", () => {
  const token = ["gh", "p_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("")

  it.live("refuses a commit that carries a secret until the human commits anyway", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "app.ts": "const a = 1\n" })

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id })
        writeFileSync(join(session.worktreePath, "app.ts"), `const token = "${token}"\n`)
        writeFileSync(join(session.worktreePath, ".env"), "DEBUG=1\n")

        const refused = yield* Effect.flip(sessions.commit(session.id, "Add config"))
        assert.strictEqual(refused._tag, "SecretsFound")
        if (refused._tag !== "SecretsFound") return
        assert.deepStrictEqual(
          refused.findings.map((finding) => [finding.file, finding.kind]),
          [
            ["app.ts", "GitHub token"],
            [".env", "Sensitive file"],
          ],
        )
        assert.notInclude(JSON.stringify(refused.findings), token)
        assert.strictEqual(git(session.worktreePath, "log", "-1", "--format=%s").trim(), "initial")

        const onlyThis = yield* Effect.flip(sessions.commit(session.id, "Only app", [".env"]))
        assert.strictEqual(onlyThis._tag, "SecretsFound")

        yield* sessions.commit(session.id, "Add config", undefined, true)
        assert.strictEqual(
          git(session.worktreePath, "log", "-1", "--format=%s").trim(),
          "Add config",
        )
      }).pipe(Effect.provide(services(home, () => [])))
    }),
  )
})
