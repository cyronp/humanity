import { ProjectId, RESTART_NOTICE, type Session, SessionId } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { goalLine } from "@/features/chat/GoalRow"
import { queueLine } from "@/features/chat/QueuedMessages"
import { turnParts } from "@/features/chat/turns"
import { notificationFor } from "@/features/notifications/notify"
import { stoppedByRestart, threadNames } from "@/features/session/state"
import { threadNow } from "@/features/sidebar/threadNow"

const session = (extra: Partial<Session> = {}): Session => ({
  id: SessionId.make("s"),
  projectId: ProjectId.make("p"),
  provider: "claude-code",
  sdkSessionId: null,
  title: "Range helper",
  branch: "main",
  inWorktree: false,
  autonomy: "ask",
  origin: "humanity",
  worktreePath: "/work/repo",
  status: "idle",
  model: null,
  effort: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...extra,
})

const reply = (text: string) => ({
  id: "m",
  sessionId: SessionId.make("s"),
  content: {
    _tag: "assistant" as const,
    blocks: [{ _tag: "text" as const, text }],
    parentToolUseId: null,
  },
  createdAt: "2026-12-01T00:00:00.000Z",
})

const news = { notifyWaiting: true, notifyFinished: true, notifyFailed: true }

describe("a thread with a goal", () => {
  it("counts as working between its turns, so it says nothing until the goal ends", () => {
    expect(notificationFor("running", session({ goal: "waiting" }), news)).toBeUndefined()
    expect(notificationFor("running", session({ goal: "running" }), news)).toBeUndefined()
    expect(notificationFor("running", session({ goal: "completed" }), news)?.title).toBe(
      "Thread finished",
    )
    expect(notificationFor("running", session({ goal: "paused" }), news)?.title).toBe("Goal paused")
    expect(notificationFor("running", session({ goal: "limit" }), news)?.title).toBe("Goal stopped")
  })

  it("says in the sidebar that it waits for its agents", () => {
    expect(threadNow(session({ goal: "waiting" }), undefined, [])).toMatchObject({
      kind: "working",
      word: "Goal",
    })
  })

  it("keeps the line that ends a goal's turn out of the chat", () => {
    expect(turnParts([reply("The export is clamped.\n\n**GOAL_CONTINUE**")]).reply).toEqual([
      { _tag: "text", text: "The export is clamped." },
    ])
    expect(turnParts([reply("GOAL_COMPLETE")]).reply).toEqual([])
    expect(turnParts([reply("GOAL_CONTINUE is the word it ends on.")]).reply).toEqual([
      { _tag: "text", text: "GOAL_CONTINUE is the word it ends on." },
    ])
  })

  it("says how far the goal is", () => {
    const spec = { objective: "Ship it", maxTurns: 5, delegate: true, checks: false }
    const at = (status: "running" | "waiting" | "completed" | "limit", turns: number) =>
      goalLine({ spec, status, turns })
    expect(at("running", 2)).toBe("Goal, turn 2 of 5.")
    expect(at("waiting", 2)).toBe("Goal, waiting for its agents.")
    expect(at("completed", 1)).toBe("Goal done in 1 turn.")
    expect(at("limit", 5)).toBe("Goal stopped after 5 turns.")
  })
})

describe("a thread that waits for others", () => {
  it("says so in the sidebar and in its queue", () => {
    const later = session({ startsAfter: { queuedId: "q", threads: ["s"] } })
    expect(threadNow(later, undefined, [])?.kind).toBe("later")
    const held = {
      id: "q",
      text: "Write the docs",
      attachments: [],
      after: ["s", "gone"],
      createdAt: "2026-12-01T00:00:00.000Z",
    }
    const names = threadNames(held.after, [session()])
    expect(names).toBe("“Range helper” and a deleted thread")
    expect(queueLine("codex", false, [held], new Date(), names)?.title).toBe(
      `Starts after ${names}.`,
    )
  })
})

describe("stoppedByRestart", () => {
  const notice = (text: string) => ({
    ...reply(""),
    content: { _tag: "notice" as const, level: "warning" as const, text },
  })

  it("holds until something else is said", () => {
    const cut = session({ status: "interrupted" })
    expect(stoppedByRestart({ session: cut, messages: [notice(RESTART_NOTICE)] })).toBe(true)
    expect(stoppedByRestart({ session: cut, messages: [notice("Other")] })).toBe(false)
    expect(
      stoppedByRestart({ session: cut, messages: [notice(RESTART_NOTICE), reply("Going on.")] }),
    ).toBe(false)
    expect(stoppedByRestart({ session: session(), messages: [notice(RESTART_NOTICE)] })).toBe(false)
  })
})
