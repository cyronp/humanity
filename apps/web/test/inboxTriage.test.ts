import { describe, expect, it } from "vitest"
import {
  type Approval,
  ChangeId,
  ConfirmationId,
  DEFAULT_PROJECT_SETTINGS,
  type Project,
  type Session,
  SessionId,
} from "@humanity/contracts"
import {
  approvalSummary,
  bulkPlan,
  inboxThreads,
  nextIndex,
  requestLine,
} from "../src/features/review/inboxTriage.ts"

const session = (id: string) =>
  ({
    id: SessionId.make(id),
    projectId: "p",
    worktreePath: "/repo",
    title: id,
  }) as unknown as Session
const project = { id: "p", settings: DEFAULT_PROJECT_SETTINGS } as unknown as Project

const change = (
  id: string,
  sessionId: string,
  filePath: string,
  kind: "create" | "modify" = "modify",
): Approval => ({
  _tag: "change",
  change: {
    id: ChangeId.make(id),
    sessionId: SessionId.make(sessionId),
    toolUseId: id,
    toolName: "Edit",
    filePath,
    kind,
    originalContent: "",
    proposedContent: "",
    hunks: [],
    status: "pending",
    createdAt: "2026-12-14T10:00:00.000Z",
  },
})

const confirmation = (
  id: string,
  sessionId: string,
  toolName: string,
  input: unknown,
): Approval => ({
  _tag: "confirmation",
  confirmation: {
    id: ConfirmationId.make(id),
    sessionId: SessionId.make(sessionId),
    toolUseId: id,
    toolName,
    input,
    status: "pending",
    createdAt: "2026-12-14T10:00:00.000Z",
  },
})

describe("approval inbox triage", () => {
  const approvals = [
    change("c1", "a", "src/app.ts"),
    confirmation("q1", "b", "AskUserQuestion", { questions: [] }),
    change("c2", "a", ".husky/pre-commit"),
    confirmation("x1", "a", "Bash", { command: "npm test" }),
    confirmation("x2", "a", "Bash", { command: "cat .env" }),
    confirmation("x3", "gone", "Bash", { command: "ls" }),
  ]

  it("groups requests by thread, in order, and drops unknown threads", () => {
    const threads = inboxThreads(approvals, [session("a"), session("b")], [project])
    expect(threads.map((thread) => [thread.session.id, thread.approvals.length])).toEqual([
      ["a", 4],
      ["b", 1],
    ])
    expect(threads[0]?.project).toBe(project)
  })

  it("never bulk-allows protected or sensitive files, questions or secrets", () => {
    const [first, second] = inboxThreads(approvals, [session("a"), session("b")], [project])
    if (first === undefined || second === undefined) throw new Error("threads expected")
    const plan = bulkPlan(first)
    expect(plan.allow.map((approval) => approval._tag)).toEqual(["change", "confirmation"])
    expect(plan.flagged.map((flag) => flag.reason)).toEqual(["protected", "sensitive"])
    expect(bulkPlan(second).flagged.map((flag) => flag.reason)).toEqual(["question"])
  })

  it("moves the focus within the list", () => {
    expect(nextIndex(0, 3, -1)).toBe(0)
    expect(nextIndex(1, 3, 1)).toBe(2)
    expect(nextIndex(2, 3, 1)).toBe(2)
    expect(nextIndex(0, 0, 1)).toBe(0)
  })
})

describe("approvalSummary", () => {
  it("says what happens to which file of a change, with its folder as the detail", () => {
    expect(approvalSummary(change("c1", "a", "src/auth/user.ts"))).toEqual({
      headline: "Edit user.ts",
      detail: "src/auth/",
    })
    expect(approvalSummary(change("c2", "a", "README.md")).detail).toBe("README.md")
    expect(approvalSummary(change("c3", "a", "src/csv.ts", "create")).headline).toBe(
      "Create csv.ts",
    )
  })

  it("uses what the agent says a command does, and shows the command itself", () => {
    const described = { command: "npm test", description: " Run the tests " }
    expect(approvalSummary(confirmation("r1", "a", "Bash", described))).toEqual({
      headline: "Run the tests",
      detail: "npm test",
    })
    expect(approvalSummary(confirmation("r2", "a", "Bash", { command: "npm test" }))).toEqual({
      headline: "Bash",
      detail: "npm test",
    })
  })
})

describe("requestLine", () => {
  it("names a change by its file and a command by its first line", () => {
    expect(requestLine(change("c1", "a", "src/auth/user.ts"))).toEqual({
      kind: "change",
      word: "Change",
      detail: "user.ts",
    })
    expect(
      requestLine(confirmation("r1", "a", "Bash", { command: "npm test\nnpm run lint" })),
    ).toEqual({ kind: "command", word: "Command", detail: "npm test" })
  })

  it("shows the question itself, and the server and tool of an MCP call", () => {
    const questions = [
      {
        question: "Which range?",
        header: "Range",
        options: [
          { label: "7 days", description: "" },
          { label: "30 days", description: "" },
        ],
      },
    ]
    expect(requestLine(confirmation("r2", "a", "AskUserQuestion", { questions })).detail).toBe(
      "Which range?",
    )
    expect(requestLine(confirmation("r3", "a", "mcp__linear__create_issue", {})).detail).toBe(
      "linear / create_issue",
    )
  })
})
