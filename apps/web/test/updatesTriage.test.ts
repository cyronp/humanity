import { type BriefingEntry, ProjectId, type Session, SessionId } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { groupByProject, sessionPulse } from "../src/features/home/awayGroups.ts"
import {
  filterEntries,
  foldBurst,
  inQuietHours,
  LEVEL_FLAGS,
  notifyLevelOf,
  type PendingNotification,
} from "../src/features/notifications/triage.ts"

const entry = (id: string, more: Partial<BriefingEntry>): BriefingEntry => ({
  id,
  kind: "completed",
  sessionId: SessionId.make(`s-${id}`),
  projectId: ProjectId.make("p"),
  threadTitle: id,
  text: "Finished.",
  messageId: null,
  at: "2026-01-01T12:00:00.000Z",
  unresolved: false,
  ...more,
})

const notification = (
  thread: string,
  kind: PendingNotification["kind"],
  title = `${thread} ${kind}`,
): PendingNotification => ({
  sessionId: SessionId.make(thread),
  projectId: ProjectId.make("p"),
  kind,
  title,
  body: "…",
})

describe("updates", () => {
  const entries = [
    entry("ask", { kind: "waiting", unresolved: true }),
    entry("error", { kind: "failed" }),
    entry("red", { kind: "checks", text: "test failed" }),
    entry("green", { kind: "checks", text: "Every check passed" }),
    entry("done", {}),
  ]
  const ids = (filter: Parameters<typeof filterEntries>[1]) =>
    filterEntries(entries, filter).map((each) => each.id)

  it("shows only what needs the human, only failures, or all of it", () => {
    expect(ids("needs-me")).toEqual(["ask"])
    expect(ids("failures")).toEqual(["error", "red"])
    expect(ids("all")).toHaveLength(5)
  })

  it("groups what happened by project, in order", () => {
    const other = ProjectId.make("q")
    const groups = groupByProject([
      entry("a", {}),
      entry("b", { projectId: other }),
      entry("c", {}),
    ])
    expect(groups.map((group) => group.entries.map((each) => each.id))).toEqual([["a", "c"], ["b"]])
  })

  it("changes its pulse when a thread changes status", () => {
    const thread = (status: Session["status"]) =>
      [{ id: SessionId.make("s"), status }] as unknown as ReadonlyArray<Session>
    expect(sessionPulse(thread("running"))).not.toBe(sessionPulse(thread("idle")))
    expect(sessionPulse(thread("idle"))).toBe(sessionPulse(thread("idle")))
  })
})

describe("notification level", () => {
  it("recognizes each level, and says when the switches match none", () => {
    for (const level of ["off", "needs-me", "failures", "all"] as const) {
      expect(notifyLevelOf(LEVEL_FLAGS[level])).toBe(level)
    }
    expect(notifyLevelOf({ ...LEVEL_FLAGS.off, notifyFinished: true })).toBe("custom")
  })
})

describe("quiet hours", () => {
  const at = (hours: number, minutes = 0) => new Date(2026, 0, 1, hours, minutes)
  const night = { quietHours: true, quietFrom: "22:00", quietTo: "08:00" }

  it("may pass midnight", () => {
    expect(inQuietHours(night, at(23))).toBe(true)
    expect(inQuietHours(night, at(7, 59))).toBe(true)
    expect(inQuietHours(night, at(8))).toBe(false)
    expect(inQuietHours(night, at(21, 59))).toBe(false)
  })

  it("may lie within a day, and rests when it is off", () => {
    const lunch = { quietHours: true, quietFrom: "12:00", quietTo: "13:00" }
    expect(inQuietHours(lunch, at(12, 30))).toBe(true)
    expect(inQuietHours(lunch, at(13))).toBe(false)
    expect(inQuietHours({ ...night, quietHours: false }, at(23))).toBe(false)
  })
})

describe("foldBurst", () => {
  it("says nothing for nothing, and leaves a single one as it is", () => {
    expect(foldBurst([])).toBeUndefined()
    const only = foldBurst([notification("a", "finished")])
    expect(only).toMatchObject({ title: "a finished", tag: "humanity-a", opensInbox: false })
  })

  it("keeps the most urgent word on one thread", () => {
    const burst = foldBurst([notification("a", "waiting"), notification("a", "finished")])
    expect(burst?.title).toBe("a waiting")
  })

  it("folds several threads into one, about the most urgent", () => {
    const burst = foldBurst([
      notification("a", "finished"),
      notification("b", "waiting"),
      notification("c", "finished"),
    ])
    expect(burst).toMatchObject({
      title: "News from 3 threads",
      body: "1 waits for you, 2 finished.",
      opensInbox: false,
    })
    expect(burst?.target.sessionId).toBe("b")
  })

  it("opens the inbox when several threads wait", () => {
    const burst = foldBurst([notification("a", "waiting"), notification("b", "waiting")])
    expect(burst?.opensInbox).toBe(true)
  })
})
