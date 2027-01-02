import { describe, expect, it } from "vitest"
import {
  type Approval,
  ChangeId,
  ConfirmationId,
  DEFAULT_PROJECT_SETTINGS,
  OUTSIDE_PATH,
  PLAN_TOOL,
  type Project,
  type Session,
  SessionId,
} from "@humanity/contracts"
import {
  bulkPlan,
  inboxThreads,
  nextIndex,
  positionOf,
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

const proposal = confirmation("p1", "a", PLAN_TOOL, {
  title: "Pick the report's dates",
  plan: "1. Read the range from the URL.",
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

  it("never bulk-allows a plan", () => {
    const [thread] = inboxThreads([proposal], [session("a")], [project])
    if (thread === undefined) throw new Error("a thread was expected")
    expect(bulkPlan(thread).allow).toEqual([])
    expect(bulkPlan(thread).flagged.map((flag) => flag.reason)).toEqual(["plan"])
  })

  it("never bulk-allows a secret, or what runs later on its own", () => {
    const thread = {
      session: session("s1"),
      project,
      approvals: [
        confirmation("k1", "s1", "SecretRequest", { label: "npm token", reason: "Publish." }),
        confirmation("k2", "s1", "ScheduleTask", { action: "create", prompt: "Check" }),
        confirmation("k3", "s1", "ThemeSet", { theme: "nord" }),
        confirmation("k4", "s1", "PresetUpdate", { action: "delete", name: "Web" }),
      ],
    }
    const { allow, flagged } = bulkPlan(thread)
    expect(allow).toEqual([thread.approvals[2]])
    expect(flagged.map((each) => each.reason)).toEqual(["value", "later", "kept"])
    expect(requestLine(thread.approvals[0]!)).toEqual({
      kind: "tool",
      word: "Asks for a secret",
      detail: "npm token",
    })
    expect(requestLine(thread.approvals[2]!).detail).toBe("Nord")
  })

  it("never bulk-allows a change outside the thread's folder", () => {
    const outside = confirmation("o1", "a", "Write", {
      file_path: "/home/me/notes.md",
      content: "",
      [OUTSIDE_PATH]: "/home/me/notes.md",
    })
    const [thread] = inboxThreads([outside], [session("a")], [project])
    if (thread === undefined) throw new Error("a thread was expected")
    expect(bulkPlan(thread).allow).toEqual([])
    expect(bulkPlan(thread).flagged.map((flag) => flag.reason)).toEqual(["outside"])
  })

  it("moves the focus within the list", () => {
    expect(nextIndex(0, 3, -1)).toBe(0)
    expect(nextIndex(1, 3, 1)).toBe(2)
    expect(nextIndex(2, 3, 1)).toBe(2)
    expect(nextIndex(0, 0, 1)).toBe(0)
  })
})

describe("positionOf", () => {
  it("stays on the same request when another arrives before it", () => {
    expect(positionOf(["new", "a", "b"], { key: "a", index: 0 })).toBe(1)
  })

  it("moves to the next request once this one is answered, or back from the end", () => {
    expect(positionOf(["a", "c"], { key: "b", index: 1 })).toBe(1)
    expect(positionOf(["a", "b"], { key: "c", index: 2 })).toBe(1)
    expect(positionOf([], { key: "a", index: 0 })).toBe(0)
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

  it("shows a plan by its title", () => {
    expect(requestLine(proposal)).toEqual({
      kind: "plan",
      word: "Plan",
      detail: "Pick the report's dates",
    })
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
