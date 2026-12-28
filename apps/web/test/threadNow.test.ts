import {
  ProjectId,
  type Session,
  SessionId,
  type SessionStatus,
  type ThreadTelemetry,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { threadNow } from "@/features/sidebar/threadNow"

const session = (status: SessionStatus): Session => ({
  id: SessionId.make("s"),
  projectId: ProjectId.make("p"),
  provider: "claude-code",
  sdkSessionId: null,
  title: "Fix login",
  branch: "main",
  worktreePath: "/repo",
  inWorktree: false,
  origin: "humanity",
  model: null,
  effort: null,
  autonomy: "ask",
  status,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
})

const line = (status: SessionStatus, extra: Partial<ThreadTelemetry> = {}) => {
  const found = threadNow(
    session(status),
    {
      sessionId: SessionId.make("s"),
      pending: 0,
      activity: null,
      backgroundAgents: 0,
      diff: null,
      toReview: null,
      pullRequest: null,
      ...extra,
    },
    [],
  )
  return found === undefined ? undefined : `${found.kind}: ${found.word} ${found.detail}`.trim()
}

const work = (files: number, commits = 0) => ({ files, additions: 12, deletions: 3, commits })
const pullRequest = (extra: Partial<NonNullable<ThreadTelemetry["pullRequest"]>> = {}) =>
  ({ number: 42, state: "open", ci: null, own: true, mergesWhenReady: false, ...extra }) as const

describe("threadNow", () => {
  it("names what the agent is doing, in the background too", () => {
    expect(line("running", { activity: "Editing src/a b.ts" })).toBe("working: Editing src/a b.ts")
    expect(line("running")).toBe("working: Working")
    expect(line("idle", { backgroundAgents: 1 })).toBe(
      "working: Working 1 sub-agent in the background",
    )
  })

  it("names what is wrong", () => {
    expect(line("error")).toBe("error: Error Stopped before it finished")
    expect(line("waiting_for_human")).toBe("input: Input Waiting for you")
    expect(line("idle", { pullRequest: pullRequest({ ci: "failing" }) })).toBe(
      "checks: Checks failed #42",
    )
  })

  it("names what is left to review: files, else the pull request, else commits", () => {
    expect(line("idle", { toReview: work(3), pullRequest: pullRequest() })).toBe(
      "review: 3 files +12 −3",
    )
    expect(
      line("idle", { toReview: work(0, 2), pullRequest: pullRequest({ ci: "passing" }) }),
    ).toBe("review: #42 checks passing")
    expect(line("idle", { pullRequest: pullRequest() })).toBe("review: #42 open")
    expect(line("idle", { pullRequest: pullRequest({ state: "draft", ci: "pending" }) })).toBe(
      "review: #42 draft, checks running",
    )
    expect(line("idle", { toReview: work(0, 1) })).toBe("review: 1 commit not merged")
  })

  it("says that a pull request merges when ready, unless files are left or checks failed", () => {
    const held = pullRequest({ mergesWhenReady: true, ci: "pending" })
    expect(line("idle", { toReview: work(0, 2), pullRequest: held })).toBe(
      "merging: #42 merges when ready",
    )
    expect(line("idle", { toReview: work(1), pullRequest: held })).toBe("review: 1 file +12 −3")
    expect(line("idle", { pullRequest: { ...held, ci: "failing" } })).toBe(
      "checks: Checks failed #42",
    )
  })

  it("says nothing about a thread with nothing left to do", () => {
    expect(line("idle")).toBeUndefined()
    expect(line("interrupted", { toReview: work(3) })).toBeUndefined()
    expect(line("idle", { pullRequest: pullRequest({ state: "merged" }) })).toBeUndefined()
  })
})
