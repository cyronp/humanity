import {
  type Approval,
  ProjectId,
  type Session,
  SessionId,
  type SessionStatus,
  type ThreadTelemetry,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { cardFacts } from "@/features/sidebar/cardFacts"
import { changeApproval, confirmationApproval } from "./screenshots/fixtures"

const session = (status: SessionStatus): Session => ({
  id: SessionId.make("s"),
  projectId: ProjectId.make("p"),
  provider: "claude-code",
  sdkSessionId: null,
  title: "Fix login",
  branch: "main",
  worktreePath: "C:\\repo",
  inWorktree: false,
  origin: "humanity",
  model: null,
  effort: null,
  autonomy: "ask",
  status,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
})

const telemetry = (extra: Partial<ThreadTelemetry> = {}): ThreadTelemetry => ({
  sessionId: SessionId.make("s"),
  pending: 0,
  activity: null,
  backgroundAgents: 0,
  progress: null,
  stuck: null,
  stopped: null,
  diff: null,
  toReview: null,
  pullRequest: null,
  ...extra,
})

const change = (filePath: string, id = filePath) =>
  changeApproval({
    id,
    sessionId: SessionId.make("s"),
    toolUseId: id,
    filePath,
    original: "a",
    proposed: "b",
  })
const confirm = (toolName: string, input: unknown) =>
  confirmationApproval({
    id: toolName,
    sessionId: SessionId.make("s"),
    toolUseId: toolName,
    toolName,
    input,
  })
const waiting = (...approvals: ReadonlyArray<Approval>) =>
  cardFacts(session("waiting_for_human"), telemetry(), approvals)

describe("cardFacts", () => {
  it("lists the files to allow by their path in the project, each once", () => {
    const card = waiting(
      change("C:\\repo\\src\\a.ts"),
      change("C:\\repo\\src\\a.ts", "again"),
      change("src/b.ts"),
    )
    expect(card.label).toBe("3 changes to allow")
    expect(card.requests).toEqual({
      shown: [
        { kind: "change", text: "src/a.ts" },
        { kind: "change", text: "src/b.ts" },
      ],
      more: 0,
    })
  })

  it("counts what does not fit", () => {
    const card = waiting(...Array.from({ length: 8 }, (_, index) => change(`src/${index}.ts`)))
    expect(card.requests.shown).toHaveLength(5)
    expect(card.requests.more).toBe(3)
  })

  it("asks every question in full", () => {
    const question = (text: string) => ({ header: "h", question: text, options: [] })
    const card = waiting(
      confirm("AskUserQuestion", { questions: [question("Stay?"), question("Where to?")] }),
    )
    expect(card.label).toBe("Asks you")
    expect(card.requests.shown.map(({ text }) => text)).toEqual(["Stay?", "Where to?"])
  })

  it("names requests of several kinds together", () => {
    const card = waiting(change("src/a.ts"), confirm("Bash", { command: "npm test\nnpm run lint" }))
    expect(card).toMatchObject({ label: "2 requests", mixed: true })
    expect(card.requests.shown[1]).toEqual({ kind: "command", text: "npm test\nnpm run lint" })
  })

  it("names the files only when all the changes in the folder are the thread's own", () => {
    const own = { files: 1, additions: 2, deletions: 1, commits: 0 }
    const diff = { files: 1, additions: 2, deletions: 1, paths: ["src/a.ts"] }
    const card = (folder: ThreadTelemetry["diff"]) =>
      cardFacts(session("idle"), telemetry({ toReview: own, diff: folder }), [])
    expect(card(diff)).toMatchObject({
      label: "Ready to review",
      changes: { files: 1, paths: { shown: ["src/a.ts"], more: 0 } },
    })
    expect(card({ ...diff, files: 2, paths: ["src/a.ts", "src/other.ts"] }).changes).toMatchObject({
      files: 1,
      paths: { shown: [], more: 0 },
    })
  })

  it("names a tool call as one, though the row calls it a command", () => {
    const card = waiting(confirm("mcp__linear__create_issue", {}))
    expect(card.label).toBe("1 tool call to allow")
    expect(card.line).toMatchObject({ kind: "command", word: "Command" })
  })

  it("tells the step and the tool call of an agent with a checklist", () => {
    const progress = { done: 3, total: 4, step: "Wire the chart" }
    expect(
      cardFacts(session("running"), telemetry({ progress, activity: "Editing a.ts" }), []),
    ).toMatchObject({ label: "3 of 4 done", details: ["Wire the chart", "Editing a.ts"] })
  })

  it("keeps a failing command as it is written", () => {
    const stuck = { key: "k", command: "npm test", count: 3 }
    expect(cardFacts(session("running"), telemetry({ stuck }), [])).toMatchObject({
      label: "Stuck",
      details: ["npm test failed 3 times"],
    })
  })

  it("says why a thread rests", () => {
    const card = (status: SessionStatus, extra: Partial<ThreadTelemetry>) =>
      cardFacts(session(status), telemetry(extra), [])
    expect(card("interrupted", { stopped: { _tag: "restart" } })).toMatchObject({
      label: "Stopped",
      details: ["By a restart"],
    })
    expect(
      card("error", { stopped: { _tag: "limit", resetsAt: null, goesOnAt: null } }),
    ).toMatchObject({ label: "Plan limit reached", details: [] })
  })

  it("says what goes on when nothing is asked", () => {
    expect(
      cardFacts(session("running"), telemetry({ activity: "Editing src/a.ts" }), []),
    ).toMatchObject({ label: "Working", details: ["Editing src/a.ts"] })
    expect(cardFacts(session("idle"), telemetry({ backgroundAgents: 2 }), [])).toMatchObject({
      label: "Waiting for agents",
      details: ["2 sub-agents in the background"],
    })
    expect(
      cardFacts(
        session("idle"),
        telemetry({ toReview: { files: 0, additions: 0, deletions: 0, commits: 2 } }),
        [],
      ),
    ).toMatchObject({ label: "Ready to review", details: ["2 commits not merged"] })
    expect(cardFacts(session("idle"), undefined, []).label).toBeUndefined()
  })
})
