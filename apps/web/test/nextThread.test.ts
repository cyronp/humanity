import {
  type Session,
  SessionId,
  type SessionStatus,
  type ThreadTelemetry,
  ProjectId,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  isNextThreadShortcut,
  nextThread,
  threadsNeedingYou,
  threadsToReview,
} from "@/features/attention/nextThread"

const session = (
  id: string,
  status: SessionStatus,
  updatedAt: string,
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
  createdAt: updatedAt,
  updatedAt,
  ...extra,
})

const facts = (
  id: string,
  extra: Partial<ThreadTelemetry> = {},
): readonly [string, ThreadTelemetry] => [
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

const changed = { toReview: { files: 1, additions: 1, deletions: 0, commits: 0 } }
const failing = {
  pullRequest: { number: 7, state: "open", ci: "failing", own: true, mergesWhenReady: false },
} satisfies Partial<ThreadTelemetry>

const nothing = new Map<string, ThreadTelemetry>()

const sessions = [
  session("err", "error", "2026-11-23T08:00:00.000Z"),
  session("late", "waiting_for_human", "2026-11-23T10:00:00.000Z"),
  session("busy", "running", "2026-11-23T07:00:00.000Z"),
  session("early", "waiting_for_human", "2026-11-23T09:00:00.000Z"),
]

describe("threadsNeedingYou", () => {
  it("puts waiting threads first, the longest waiting first, then errors", () => {
    expect(threadsNeedingYou(sessions, nothing).map((each) => each.id)).toEqual([
      "early",
      "late",
      "err",
    ])
  })

  it("adds threads whose checks failed, after the errors", () => {
    const red = session("red", "idle", "2026-11-23T06:00:00.000Z")
    const all = [red, ...sessions]
    expect(threadsNeedingYou(all, new Map([facts("red", failing)])).map(({ id }) => id)).toEqual([
      "early",
      "late",
      "err",
      "red",
    ])
  })
})

describe("nextThread", () => {
  const next = (
    all: ReadonlyArray<Session>,
    currentId: string | undefined,
    telemetry: ReadonlyMap<string, ThreadTelemetry> = nothing,
  ) => {
    const found = nextThread(all, telemetry, currentId)
    return found === undefined ? undefined : [found.reason, found.session.id]
  }

  it("starts at the first and goes round from the thread that is open", () => {
    expect(next(sessions, undefined)).toEqual(["needs-you", "early"])
    expect(next(sessions, "busy")).toEqual(["needs-you", "early"])
    expect(next(sessions, "early")).toEqual(["needs-you", "late"])
    expect(next(sessions, "err")).toEqual(["needs-you", "early"])
  })

  it("has nowhere to go when only the open thread needs you, or none does", () => {
    expect(next([sessions[1] as Session], "late")).toBeUndefined()
    expect(next([sessions[2] as Session], undefined)).toBeUndefined()
  })

  it("goes on to finished work, unread first, then to other unread threads", () => {
    const seen = session("seen", "idle", "2026-11-23T12:00:00.000Z")
    const fresh = session("fresh", "idle", "2026-11-23T11:00:00.000Z", {
      unreadAt: "2026-11-23T11:00:00.000Z",
    })
    const answer = session("answer", "idle", "2026-11-23T13:00:00.000Z", {
      unreadAt: "2026-11-23T13:00:00.000Z",
    })
    const waiting = sessions[1] as Session
    const telemetry = new Map([facts("seen", changed), facts("fresh", changed)])
    expect(threadsToReview([seen, answer, fresh], telemetry).map(({ id }) => id)).toEqual([
      "fresh",
      "seen",
    ])
    expect(next([seen, answer, fresh, waiting], "seen", telemetry)).toEqual(["needs-you", "late"])
    expect(next([seen, answer, fresh, waiting], "late", telemetry)).toEqual(["review", "fresh"])
    expect(next([seen, answer, fresh], "fresh", telemetry)).toEqual(["review", "seen"])
    expect(next([answer, fresh], "fresh", telemetry)).toEqual(["unread", "answer"])
    expect(next([answer], "answer", telemetry)).toBeUndefined()
  })
})

describe("isNextThreadShortcut", () => {
  const press = (
    key: string,
    mods: Partial<Record<"ctrlKey" | "metaKey" | "shiftKey" | "altKey", boolean>>,
  ) => ({
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  })
  it("is Ctrl+J, or Cmd+J on a Mac", () => {
    expect(isNextThreadShortcut(press("j", { ctrlKey: true }), false)).toBe(true)
    expect(isNextThreadShortcut(press("J", { metaKey: true }), true)).toBe(true)
    expect(isNextThreadShortcut(press("j", { ctrlKey: true, shiftKey: true }), false)).toBe(false)
    expect(isNextThreadShortcut(press("j", { metaKey: true }), false)).toBe(false)
  })
})
