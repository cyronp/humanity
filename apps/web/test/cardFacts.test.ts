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

  it("says what goes on when nothing is asked", () => {
    expect(
      cardFacts(session("running"), telemetry({ activity: "Editing src/a.ts" }), []),
    ).toMatchObject({ label: "Working", detail: "Editing src/a.ts" })
    expect(cardFacts(session("idle"), telemetry({ backgroundAgents: 2 }), [])).toMatchObject({
      label: "Working",
      detail: "2 sub-agents in the background",
    })
    expect(
      cardFacts(
        session("idle"),
        telemetry({ toReview: { files: 0, additions: 0, deletions: 0, commits: 2 } }),
        [],
      ),
    ).toMatchObject({ label: "Ready to review", detail: "2 commits not merged" })
    expect(cardFacts(session("idle"), undefined, []).label).toBeUndefined()
  })
})
