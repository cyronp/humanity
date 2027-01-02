import { SessionId, type SessionStatus, type ThreadTelemetry } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  attentionLabel,
  attentionOf,
  attentionTotal,
  BADGE_SIZE,
  badgeBitmap,
  badgeText,
} from "../src/attention.ts"

const pixel = (bitmap: Buffer, x: number, y: number) => {
  const at = (y * BADGE_SIZE + x) * 4
  return { b: bitmap[at], g: bitmap[at + 1], r: bitmap[at + 2], a: bitmap[at + 3] }
}

const thread = (id: string, status: SessionStatus) => ({ id: SessionId.make(id), status })

const failing = (id: string): ThreadTelemetry => ({
  sessionId: SessionId.make(id),
  pending: 0,
  activity: null,
  backgroundAgents: 0,
  progress: null,
  stuck: null,
  stopped: null,
  diff: null,
  toReview: null,
  pullRequest: { number: 7, state: "open", ci: "failing", own: true, mergesWhenReady: false },
})

describe("attentionOf", () => {
  it("counts the threads that wait for the human and those stopped on an error", () => {
    const attention = attentionOf(
      [
        thread("a", "waiting_for_human"),
        thread("b", "running"),
        thread("c", "error"),
        thread("d", "waiting_for_human"),
        thread("e", "ended"),
      ],
      [],
    )
    expect(attention).toEqual({ waiting: 2, errors: 1, checks: 0, working: true })
    expect(attentionTotal(attention)).toBe(3)
  })

  it("leaves out a thread that goes on by itself when the plan's limit resets", () => {
    const stopped = (id: string, goesOnAt: string | null): ThreadTelemetry => ({
      ...failing(id),
      pullRequest: null,
      stopped: { _tag: "limit", resetsAt: null, goesOnAt },
    })
    const attention = attentionOf(
      [thread("a", "error"), thread("b", "error")],
      [stopped("a", "2026-12-01T18:00:00.000Z"), stopped("b", null)],
    )
    expect(attention).toEqual({ waiting: 0, errors: 1, checks: 0, working: false })
  })

  it("counts finished threads whose pull request has failing checks", () => {
    const attention = attentionOf(
      [thread("a", "idle"), thread("b", "running"), thread("c", "idle")],
      [failing("a"), failing("b")],
    )
    expect(attention).toEqual({ waiting: 0, errors: 0, checks: 1, working: true })
    expect(attentionLabel(attention)).toBe("1 pull request has failing checks")
  })

  it("names both counts for the taskbar's description", () => {
    expect(attentionLabel({ waiting: 1, errors: 0, checks: 0, working: false })).toBe(
      "1 thread waits for you",
    )
    expect(attentionLabel({ waiting: 2, errors: 1, checks: 0, working: true })).toBe(
      "2 threads wait for you, 1 thread stopped on an error",
    )
    expect(attentionLabel({ waiting: 0, errors: 0, checks: 0, working: false })).toBe("")
  })
})

describe("badgeBitmap", () => {
  it("is a round badge with its count in white, transparent in the corners", () => {
    const bitmap = badgeBitmap({ waiting: 1, errors: 0, checks: 0, working: false })
    expect(bitmap.length).toBe(BADGE_SIZE * BADGE_SIZE * 4)
    expect(pixel(bitmap, 0, 0).a).toBe(0)
    expect(pixel(bitmap, 16, 16)).toEqual({ r: 255, g: 255, b: 255, a: 255 })
    expect(pixel(bitmap, 4, 16)).toMatchObject({ r: 0xd9, a: 255 })
  })

  it("turns red when a thread stopped on an error or its checks failed", () => {
    const red = { r: 0xe5 }
    expect(
      pixel(badgeBitmap({ waiting: 1, errors: 1, checks: 0, working: false }), 4, 16),
    ).toMatchObject(red)
    expect(
      pixel(badgeBitmap({ waiting: 1, errors: 0, checks: 1, working: false }), 4, 16),
    ).toMatchObject(red)
  })

  it("caps the count it draws", () => {
    expect(badgeText(3)).toBe("3")
    expect(badgeText(12)).toBe("9+")
  })
})
