import { describe, expect, it } from "vitest"
import { attentionLevel, checksFailed, type ThreadTelemetry } from "../src/index.ts"

type Facts = Pick<ThreadTelemetry, "backgroundAgents" | "toReview" | "pullRequest" | "stopped">

const facts = (extra: Partial<Facts> = {}): Facts => ({
  backgroundAgents: 0,
  toReview: null,
  pullRequest: null,
  stopped: null,
  ...extra,
})

const pullRequest = (extra: Partial<NonNullable<Facts["pullRequest"]>> = {}) =>
  ({ number: 7, state: "open", ci: null, own: true, mergesWhenReady: false, ...extra }) as const

const toReview = { files: 2, additions: 9, deletions: 1, commits: 0 }

describe("a pull request that merges when ready", () => {
  const held = pullRequest({ mergesWhenReady: true, ci: "pending" })

  it("is not left to review, though its commits are not merged yet", () => {
    const commits = { files: 0, additions: 0, deletions: 0, commits: 3 }
    expect(attentionLevel({ status: "idle" }, facts({ pullRequest: held }))).toBe("recent")
    expect(
      attentionLevel({ status: "idle" }, facts({ pullRequest: held, toReview: commits })),
    ).toBe("recent")
  })

  it("still asks for the human when files are left or its checks fail", () => {
    expect(attentionLevel({ status: "idle" }, facts({ pullRequest: held, toReview }))).toBe(
      "review",
    )
    const failing = facts({ pullRequest: { ...held, ci: "failing" } })
    expect(attentionLevel({ status: "idle" }, failing)).toBe("needs-you")
  })
})

describe("a thread stopped at the plan's limit", () => {
  const limit = (goesOnAt: string | null) =>
    facts({ stopped: { _tag: "limit", resetsAt: "2026-12-01T18:00:00.000Z", goesOnAt } })

  it("needs the human only when nothing is set to go on by itself", () => {
    expect(attentionLevel({ status: "error" }, limit(null))).toBe("needs-you")
    expect(attentionLevel({ status: "error" }, limit("2026-12-01T18:01:00.000Z"))).toBe("recent")
  })
})

describe("attentionLevel", () => {
  it("counts a goal that goes on by itself as working, and one that stopped as not", () => {
    expect(attentionLevel({ status: "idle", goal: "waiting" }, undefined)).toBe("working")
    expect(attentionLevel({ status: "idle", goal: "running" }, undefined)).toBe("working")
    expect(attentionLevel({ status: "idle", goal: "paused" }, undefined)).toBe("recent")
  })

  it("asks for the human when a thread waits, failed, or its pull request's checks failed", () => {
    expect(attentionLevel({ status: "waiting_for_human" }, undefined)).toBe("needs-you")
    expect(attentionLevel({ status: "error" }, undefined)).toBe("needs-you")
    const failing = facts({ pullRequest: pullRequest({ ci: "failing" }) })
    expect(attentionLevel({ status: "idle" }, failing)).toBe("needs-you")
    expect(attentionLevel({ status: "interrupted" }, failing)).toBe("needs-you")
    expect(checksFailed({ status: "idle" }, failing)).toBe(true)
  })

  it("leaves failing checks alone while the agent works, or once the thread is put away", () => {
    const failing = facts({ pullRequest: pullRequest({ ci: "failing" }) })
    expect(attentionLevel({ status: "running" }, failing)).toBe("working")
    expect(attentionLevel({ status: "idle", archivedAt: "2026-12-01" }, failing)).toBe("recent")
    expect(attentionLevel({ status: "idle" }, { ...failing, backgroundAgents: 1 })).toBe("working")
    const merged = facts({ pullRequest: pullRequest({ ci: "failing", state: "merged" }) })
    expect(attentionLevel({ status: "idle" }, merged)).toBe("recent")
    const shared = facts({ pullRequest: pullRequest({ ci: "failing", own: false }) })
    expect(attentionLevel({ status: "idle" }, shared)).toBe("recent")
  })

  it("offers finished work that is not merged yet", () => {
    expect(attentionLevel({ status: "idle" }, facts({ toReview }))).toBe("review")
    expect(attentionLevel({ status: "idle" }, facts({ pullRequest: pullRequest() }))).toBe("review")
    expect(
      attentionLevel({ status: "idle" }, facts({ pullRequest: pullRequest({ state: "draft" }) })),
    ).toBe("review")
    expect(attentionLevel({ status: "interrupted" }, facts({ toReview }))).toBe("recent")
    expect(attentionLevel({ status: "idle", archivedAt: "2026-12-01" }, facts({ toReview }))).toBe(
      "recent",
    )
  })

  it("counts background sub-agents as work, and nothing left as recent", () => {
    expect(attentionLevel({ status: "idle" }, facts({ backgroundAgents: 2, toReview }))).toBe(
      "working",
    )
    expect(attentionLevel({ status: "idle" }, facts())).toBe("recent")
    expect(attentionLevel({ status: "idle" }, undefined)).toBe("recent")
    expect(attentionLevel({ status: "ended" }, facts({ toReview }))).toBe("recent")
  })
})
