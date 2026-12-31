import {
  ProjectId,
  type Session,
  SessionId,
  type SessionStatus,
  type ThreadTelemetry,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { formatWhen } from "@/features/session/usage"
import { quartersOf } from "@/features/sidebar/ProgressPie"
import { threadNow } from "@/features/sidebar/threadNow"
import { sameTelemetry } from "@/features/telemetry/atoms"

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

const at = new Date("2026-12-01T12:00:00.000Z")

const facts = (extra: Partial<ThreadTelemetry> = {}): ThreadTelemetry => ({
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

const line = (
  status: SessionStatus,
  extra: Partial<ThreadTelemetry> = {},
  more: Partial<Session> = {},
) => {
  const found = threadNow({ ...session(status), ...more }, facts(extra), [], at)
  return found === undefined ? undefined : `${found.kind}: ${found.word} ${found.detail}`.trim()
}

const work = (files: number, commits = 0) => ({ files, additions: 12, deletions: 3, commits })
const pullRequest = (extra: Partial<NonNullable<ThreadTelemetry["pullRequest"]>> = {}) =>
  ({ number: 42, state: "open", ci: null, own: true, mergesWhenReady: false, ...extra }) as const

describe("threadNow", () => {
  it("names what the agent is doing, and the agents it waits for", () => {
    expect(line("running", { activity: "Editing src/a b.ts" })).toBe(
      "working: Working Editing src/a b.ts",
    )
    expect(line("running")).toBe("working: Working Thinking")
    expect(line("idle", { backgroundAgents: 1 })).toBe("agents: Agents 1 sub-agent")
    expect(line("idle", {}, { goal: "running" })).toBe("working: Working On its goal")
    expect(line("idle", {}, { goal: "waiting" })).toBe("agents: Goal Waiting for its agents")
  })

  it("counts the finished steps of a checklist", () => {
    const progress = { done: 2, total: 9, step: "Port the retry rules" }
    expect(line("running", { progress, activity: "Reading a.ts" })).toBe(
      "working: 2 of 9 Port the retry rules",
    )
    expect(threadNow(session("running"), facts({ progress }), [])?.progress).toEqual({
      done: 2,
      total: 9,
    })
  })

  it("says that the agent is stuck before how far it is", () => {
    const stuck = { key: "k", command: "npm test", count: 3 }
    const progress = { done: 1, total: 2, step: "Test" }
    expect(line("running", { stuck, progress })).toBe("stuck: Stuck npm test failed 3 times")
  })

  it("names what is wrong", () => {
    expect(line("error")).toBe("error: Error Stopped before it finished")
    expect(line("waiting_for_human")).toBe("question: Asks Waiting for you")
    expect(line("idle", { pullRequest: pullRequest({ ci: "failing" }) })).toBe(
      "checks: Checks failed Pull request #42",
    )
  })

  it("says when a thread at the plan's limit goes on", () => {
    const limit = (resetsAt: string | null, goesOnAt: string | null = null) =>
      line("error", { stopped: { _tag: "limit", resetsAt, goesOnAt } })
    const later = "2026-12-01T13:00:00.000Z"
    const clock = formatWhen(later, at)
    expect(limit(later)).toBe(`limit: Limit Resets at ${clock}`)
    expect(limit(null, later)).toBe(`limit: Limit Goes on at ${clock}`)
    expect(limit("2026-12-01T11:00:00.000Z")).toBe("limit: Limit Has reset")
    expect(limit(null)).toBe("limit: Limit Plan limit reached")
  })

  it("says who stopped a thread, once that is known", () => {
    expect(line("interrupted")).toBe("stopped: Stopped")
    expect(line("interrupted", { stopped: { _tag: "human" } })).toBe("stopped: Stopped By you")
    expect(line("interrupted", { stopped: { _tag: "restart" } })).toBe(
      "stopped: Stopped By a restart",
    )
  })

  it("says that a thread goes on in the terminal", () => {
    const cliSince = "2026-12-01T11:00:00.000Z"
    expect(line("idle", { toReview: work(1) }, { cliSince })).toBe(
      "cli: Terminal Open in Claude Code",
    )
    expect(line("running", {}, { cliSince })).toBe("working: Working Thinking")
  })

  it("names what is left to review: files, else the pull request, else commits", () => {
    expect(line("idle", { toReview: work(3), pullRequest: pullRequest() })).toBe(
      "review: Review 3 files +12 −3",
    )
    expect(
      line("idle", { toReview: work(0, 2), pullRequest: pullRequest({ ci: "passing" }) }),
    ).toBe("review: Review #42, checks passing")
    expect(line("idle", { pullRequest: pullRequest() })).toBe("review: Review Pull request #42")
    expect(line("idle", { pullRequest: pullRequest({ state: "draft", ci: "pending" }) })).toBe(
      "review: Review #42, draft, checks running",
    )
    expect(line("idle", { toReview: work(0, 1) })).toBe("review: Review 1 commit not merged")
  })

  it("says that a pull request merges when ready, unless files are left or checks failed", () => {
    const held = pullRequest({ mergesWhenReady: true, ci: "pending" })
    expect(line("idle", { toReview: work(0, 2), pullRequest: held })).toBe(
      "merging: Merging Pull request #42",
    )
    expect(line("idle", { toReview: work(1), pullRequest: held })).toBe(
      "review: Review 1 file +12 −3",
    )
    expect(line("idle", { pullRequest: { ...held, ci: "failing" } })).toBe(
      "checks: Checks failed Pull request #42",
    )
  })

  it("says that the thread's own pull request is merged", () => {
    const merged = pullRequest({ state: "merged" })
    expect(line("idle", { pullRequest: merged })).toBe("merged: Merged Pull request #42")
    expect(line("idle", { pullRequest: { ...merged, own: false } })).toBeUndefined()
    expect(line("idle", { pullRequest: merged, toReview: work(0, 1) })).toBe(
      "review: Review 1 commit not merged",
    )
  })

  it("says nothing about a thread with nothing left to do", () => {
    expect(line("idle")).toBeUndefined()
    expect(line("ended", { pullRequest: pullRequest({ state: "merged" }) })).toBeUndefined()
  })
})

describe("quartersOf", () => {
  it("fills a quarter from the first finished step, and all of it only at the end", () => {
    expect([0, 1, 2, 3, 4].map((done) => quartersOf(done, 4))).toEqual([0, 1, 2, 3, 4])
    expect(quartersOf(1, 40)).toBe(1)
    expect(quartersOf(39, 40)).toBe(3)
    expect(quartersOf(0, 0)).toBe(0)
  })
})

describe("sameTelemetry", () => {
  it("notices every fact a row shows", () => {
    const progress = { done: 1, total: 4, step: "Test" }
    const stuck = { key: "k", command: "npm test", count: 3 }
    const limit = { _tag: "limit", resetsAt: null, goesOnAt: null } as const
    const known = facts({ progress, stuck, stopped: limit })
    expect(
      sameTelemetry(
        known,
        facts({ progress: { ...progress }, stuck: { ...stuck }, stopped: { ...limit } }),
      ),
    ).toBe(true)
    for (const changed of [
      { progress: { ...progress, done: 2 } },
      { progress: { ...progress, step: "Ship" } },
      { progress: null },
      { stuck: { ...stuck, count: 4 } },
      { stuck: null },
      { stopped: { ...limit, goesOnAt: "2026-12-01T13:00:00.000Z" } },
      { stopped: { _tag: "human" } as const },
    ]) {
      expect(sameTelemetry(known, { ...known, ...changed })).toBe(false)
    }
  })
})
