import type { ChecksResult, PlanUsage } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  checksLabel,
  citation,
  commentsLabel,
  composeMessage,
  type DraftBlock,
  isLongPaste,
  lineCount,
  PASTE_CHARACTERS,
  PASTE_LINES,
  pasteLabel,
  spliceText,
} from "@/features/chat/blocks"
import { spentLine } from "@/features/chat/BudgetRow"
import { queuedNote } from "@/features/chat/QueuedMessages"
import { inOrder, moveTo, sameOrder } from "@/features/chat/queueOrder"
import { type ShelfPlace, type ShelfUrgency, topPlace } from "@/features/chat/shelfPlaces"
import { formatWhen, sendTimeAfter, usageLimit } from "@/features/session/usage"
import { createClaims } from "@/lib/claims"

const block = (text: string): DraftBlock => ({ id: text, kind: "log", title: "Log", text })

describe("folded blocks", () => {
  it("keeps the prompt first and marks every line of an agent citation as quoted", () => {
    const { text, label } = citation("First line\r\n\r\n  next line")
    expect(text).toBe("First line\n\n  next line")
    expect(label).toEqual({
      kind: "citation",
      title: "Agent reply",
      detail: "First line next line",
    })
    expect(composeMessage("Explain this", [{ id: "one", text, ...label }])).toBe(
      "Explain this\n\nFrom the agent’s reply:\n> First line\n>\n>   next line",
    )
  })

  it("quotes updated excerpts once and leaves other blocks unchanged", () => {
    const first = citation("old")
    const second = citation("second")
    expect(
      composeMessage("Compare", [
        { id: "a", ...first.label, text: "revised" },
        block("Log entry"),
        { id: "b", ...second.label, text: second.text },
      ]),
    ).toBe(
      "Compare\n\nFrom the agent’s reply:\n> revised\n\nLog entry\n\nFrom the agent’s reply:\n> second",
    )
  })

  it("go with the message as plain text, after what was typed", () => {
    expect(composeMessage("  /fix this ", [block("one\n"), block("two")])).toBe(
      "/fix this\n\none\n\ntwo",
    )
    expect(composeMessage("", [block("only")])).toBe("only")
    expect(composeMessage("  ", [])).toBe("")
  })

  it("folds a paste only when it is long", () => {
    const lines = (count: number) => Array.from({ length: count }, () => "x").join("\n")
    expect(isLongPaste(lines(PASTE_LINES))).toBe(false)
    expect(isLongPaste(`${lines(PASTE_LINES)}\n`)).toBe(false)
    expect(isLongPaste(lines(PASTE_LINES + 1))).toBe(true)
    expect(isLongPaste("x".repeat(PASTE_CHARACTERS + 1))).toBe(true)
    expect(lineCount("a\r\nb\r\nc")).toBe(3)
    expect(pasteLabel("a\nb").detail).toBe("2 lines")
  })

  it("puts text back where the caret is", () => {
    expect(spliceText("ab", "XY", 1, 1)).toEqual({ text: "aXYb", caret: 3 })
    expect(spliceText("abcd", "-", 1, 3)).toEqual({ text: "a-d", caret: 2 })
    expect(spliceText("ab", "!", 9, 9)).toEqual({ text: "ab!", caret: 3 })
  })

  it("names what is inside", () => {
    const result = (suite: string, outcome: ChecksResult["outcome"]) =>
      ({ suite, outcome }) as ChecksResult
    expect(checksLabel([result("lint", "passed"), result("test", "failed")]).detail).toBe("test")
    expect(commentsLabel([{ path: "src/a.ts" }, { path: "src/a.ts" }])).toMatchObject({
      title: "2 review comments",
      detail: "a.ts",
    })
    expect(commentsLabel([{ path: "a.ts" }, { path: "b.ts" }]).detail).toBe("2 files")
    expect(commentsLabel([{ path: null }]).detail).toBeUndefined()
  })
})

describe("a queued message's note", () => {
  const now = new Date(2026, 11, 22, 14, 0)
  const message = { id: "a", text: "a", attachments: [], createdAt: now.toISOString() }
  const later = new Date(2026, 11, 22, 16, 41).toISOString()

  it("says what a message waits for, and nothing when it is only next", () => {
    expect(queuedNote(message, now)).toBeUndefined()
    expect(queuedNote({ ...message, sendAt: later }, now)).toBe(`Goes at ${formatWhen(later, now)}`)
    expect(queuedNote({ ...message, after: ["b"] }, now)).toBe("Starts after another thread")
  })
})

describe("the composer's tab", () => {
  const place = (id: string, urgency: ShelfUrgency): ShelfPlace => ({ id, urgency, tone: "muted" })

  it("shows the most urgent notice", () => {
    expect(topPlace([])).toBeUndefined()
    expect(
      topPlace([place("model", "note"), place("cap", "blocked"), place("lost", "offline")])?.id,
    ).toBe("lost")
    expect(topPlace([place("cap", "blocked"), place("not sent", "failed")])?.id).toBe("not sent")
  })

  it("keeps an open form in place when something fails", () => {
    expect(topPlace([place("template", "form"), place("not sent", "failed")])?.id).toBe("template")
  })

  it("shows the newest failure, and otherwise the notice that came first", () => {
    expect(topPlace([place("a", "failed"), place("b", "failed")])?.id).toBe("b")
    expect(topPlace([place("a", "blocked"), place("b", "blocked")])?.id).toBe("a")
  })

  it("says how much of a cap is used", () => {
    expect(spentLine({ scope: "day", unit: "usd", spent: 10.02, cap: 10 })).toBe(
      "$10.02 of today's $10.00 is used.",
    )
    expect(spentLine({ scope: "thread", unit: "tokens", spent: 52_000, cap: 50_000 })).toBe(
      "52k tokens of this thread's 50k tokens is used.",
    )
  })
})

describe("queue order", () => {
  it("moves one message and keeps the rest in order", () => {
    expect(moveTo(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"])
    expect(moveTo(["a", "b", "c"], "a", 9)).toEqual(["b", "c", "a"])
    expect(moveTo(["a", "b"], "z", 0)).toEqual(["a", "b"])
  })

  it("shows a new message last while an order is being saved", () => {
    const items = ["a", "b", "c"].map((id) => ({ id }))
    expect(inOrder(items, ["b", "a"]).map((item) => item.id)).toEqual(["b", "a", "c"])
    expect(inOrder(items, undefined)).toBe(items)
    expect(sameOrder(["a", "b"], ["a", "b"])).toBe(true)
    expect(sameOrder(["a", "b"], ["b", "a"])).toBe(false)
  })
})

describe("usage limit", () => {
  const now = new Date("2026-12-22T14:00:00.000Z")
  const plan = (five: number, seven: number): PlanUsage =>
    ({
      fiveHour: { utilization: five, resetsAt: "2026-12-22T16:40:00.000Z" },
      sevenDay: { utilization: seven, resetsAt: "2026-12-24T09:00:00.000Z" },
      models: [],
    }) as unknown as PlanUsage

  it("shows only after a turn stopped on it", () => {
    expect(usageLimit(null, plan(100, 40), now)).toBeUndefined()
    expect(usageLimit("The build broke", plan(40, 40), now)).toBeUndefined()
  })

  it("waits for the last full window to reset", () => {
    expect(usageLimit("usage limit reached", plan(100, 40), now)?.resetsAt).toBe(
      "2026-12-22T16:40:00.000Z",
    )
    expect(usageLimit("usage limit reached", plan(100, 100), now)?.resetsAt).toBe(
      "2026-12-24T09:00:00.000Z",
    )
  })

  it("does not guess a time it was not told", () => {
    expect(usageLimit("429 too many requests", plan(40, 40), now)).toEqual({ resetsAt: null })
    expect(usageLimit("usage limit reached", null, now)).toEqual({ resetsAt: null })
  })

  it("sends a little after the reset", () => {
    expect(sendTimeAfter("2026-12-22T16:40:00.000Z")).toBe("2026-12-22T16:41:00.000Z")
  })
})

describe("connection notice", () => {
  it("is claimed while at least one composer shows it", () => {
    const claims = createClaims()
    const first = claims.claim()
    const second = claims.claim()
    first()
    first()
    expect(claims.claimed()).toBe(true)
    second()
    expect(claims.claimed()).toBe(false)
  })
})
