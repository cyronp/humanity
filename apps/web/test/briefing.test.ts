import {
  ProjectId,
  type Session,
  SessionId,
  type SessionStatus,
  type ThreadTelemetry,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { briefingOf } from "@/features/home/briefing"

const session = (
  id: string,
  status: SessionStatus,
  hour: number,
  extra: Partial<Session> = {},
): Session => ({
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
  autonomy: "ask",
  status,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: `2026-12-10T${String(hour).padStart(2, "0")}:00:00.000Z`,
  ...extra,
})

const telemetry = (
  sessionId: string,
  files: number,
  state?: "open" | "draft" | "merged" | "closed",
): readonly [string, ThreadTelemetry] => [
  sessionId,
  {
    sessionId: SessionId.make(sessionId),
    pending: 0,
    activity: null,
    backgroundAgents: 0,
    progress: null,
    stuck: null,
    stopped: null,
    diff: null,
    toReview: files === 0 ? null : { files, additions: files, deletions: 0, commits: 0 },
    pullRequest:
      state === undefined
        ? null
        : { number: 1, state, ci: null, own: true, mergesWhenReady: false },
  },
]

const ids = (sessions: ReadonlyArray<Session>) => sessions.map((each) => each.id)

describe("briefingOf", () => {
  it("queues what needs the human, the longest waiting first, then errors", () => {
    const { needsYou } = briefingOf(
      [
        session("error", "error", 1),
        session("late", "waiting_for_human", 9),
        session("early", "waiting_for_human", 8),
      ],
      new Map(),
    )
    expect(ids(needsYou)).toEqual(["early", "late", "error"])
  })

  it("offers finished work with changes or an open pull request, unread first", () => {
    const { ready } = briefingOf(
      [
        session("clean", "idle", 9),
        session("changed", "idle", 8),
        session("unread", "idle", 7, { unreadAt: "2026-12-10T07:00:00.000Z" }),
        session("draft", "idle", 6),
        session("merged", "idle", 5),
        session("shelved", "idle", 4, { archivedAt: "2026-12-10T04:00:00.000Z" }),
      ],
      new Map([
        telemetry("clean", 0),
        telemetry("changed", 2),
        telemetry("unread", 1),
        telemetry("draft", 0, "draft"),
        telemetry("merged", 0, "merged"),
        telemetry("shelved", 3),
      ]),
    )
    expect(ids(ready)).toEqual(["unread", "changed", "draft"])
  })

  it("leaves out finished work with nothing to review", () => {
    expect(briefingOf([session("done", "idle", 9)], new Map())).toEqual({
      needsYou: [],
      working: [],
      ready: [],
    })
    expect(ids(briefingOf([session("busy", "running", 9)], new Map()).working)).toEqual(["busy"])
  })
})
