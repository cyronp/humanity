import {
  type Approval,
  ProjectId,
  type Session,
  SessionId,
  type ThreadTelemetry,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { promptHistory } from "@/features/chat/composerKeys"
import { leadLine, teamFacts, teamOf } from "@/features/team/team"
import { reportsTitle } from "@/features/team/TeamReports"

const session = (id: string, extra: Partial<Session> = {}): Session => ({
  id: SessionId.make(id),
  projectId: ProjectId.make("p"),
  provider: "claude-code",
  sdkSessionId: null,
  title: id,
  branch: "main",
  worktreePath: "/repo",
  inWorktree: false,
  origin: "humanity",
  model: null,
  effort: null,
  autonomy: "auto",
  status: "idle",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...extra,
})

const opened = (id: string, parentId: string, extra: Partial<Session> = {}) =>
  session(id, { parentId: SessionId.make(parentId), relation: "opened", ...extra })

const facts = (id: string, extra: Partial<ThreadTelemetry>): [string, ThreadTelemetry] => [
  id,
  {
    sessionId: SessionId.make(id),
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
  },
]

const toReview = { files: 2, additions: 9, deletions: 1, commits: 1 }
const lead = session("lead")
const review = opened("review", "lead")
const works = opened("works", "lead", { status: "running" })
const asks = opened("asks", "works", { status: "waiting_for_human" })
const later = opened("later", "lead", { startsAfter: { queuedId: "q", threads: ["works"] } })
const telemetry = new Map([facts("review", { toReview })])

const question: Approval = {
  _tag: "confirmation",
  confirmation: {
    id: "c",
    sessionId: asks.id,
    toolUseId: "t",
    toolName: "Bash",
    input: { command: "npm test" },
    createdAt: "2026-12-01T00:00:00.000Z",
  },
} as Approval

const team = (sessions: ReadonlyArray<Session>) => teamOf("lead", sessions, telemetry, [question])
const said = (own: Session, members: ReadonlyArray<Session>) => {
  const line = leadLine(own, undefined, team([own, ...members]), telemetry)
  return line === undefined ? undefined : [line.word, line.detail]
}

describe("a lead's team", () => {
  it("holds every thread below it that is still around, with what each asks", () => {
    const members = team([
      lead,
      review,
      works,
      asks,
      later,
      opened("gone", "lead", { archivedAt: "2026-12-02T00:00:00.000Z" }),
      opened("ended", "lead", { status: "ended" }),
      session("fork", { parentId: lead.id, relation: "forked" }),
    ])
    expect(members.map(({ session: each, state }) => `${each.id}:${state}`)).toEqual([
      "review:review",
      "works:working",
      "asks:asks",
      "later:later",
    ])
    expect(members.find(({ state }) => state === "asks")?.requests).toEqual([question])
    expect(teamFacts(members).map(({ text }) => text)).toEqual([
      "1 asks",
      "1 working",
      "1 to review",
      "1 not started",
    ])
  })

  it("says in the lead's row what needs the human first", () => {
    expect(said(lead, [review, works, asks])).toEqual(["1 asks", "1 working, 1 to review"])
    expect(said(lead, [review, works])).toEqual(["1 working", "1 to review"])
    expect(said(lead, [review])).toEqual(["1 to review", ""])
    expect(said(lead, [opened("done", "lead")])).toBeUndefined()
  })

  it("keeps the lead's own news while it works, unless its team needs the human", () => {
    const running = session("lead", { status: "running" })
    expect(said(running, [review])).toBeUndefined()
    expect(said(running, [review, works, asks])?.[0]).toBe("1 asks")
    expect(said(session("lead", { status: "waiting_for_human" }), [works, asks])).toBeUndefined()
  })
})

describe("what a team reported", () => {
  const title = (...finished: ReadonlyArray<boolean>) =>
    reportsTitle({
      threads: finished.map((each, at) => ({ id: `${at}`, finished: each })),
      alone: true,
    })

  it("is named by how the threads stopped", () => {
    expect(title(true)).toBe("1 thread finished")
    expect(title(true, true)).toBe("2 threads finished")
    expect(title(false)).toBe("1 thread stopped")
    expect(title(true, false)).toBe("1 thread finished, 1 stopped")
  })

  it("does not come back as something the human wrote", () => {
    const message = (
      id: string,
      content: Parameters<typeof promptHistory>[0][number]["content"],
    ) => ({
      id,
      sessionId: lead.id,
      createdAt: "2026-12-01T00:00:00.000Z",
      content,
    })
    const reports = { threads: [{ id: "a", finished: true }], alone: true }
    expect(
      promptHistory([
        message("1", { _tag: "user", text: "Split it" }),
        message("2", { _tag: "user", text: "Thread a finished", reports }),
      ]),
    ).toEqual(["Split it"])
  })
})
