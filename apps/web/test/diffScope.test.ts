import type { TurnChanges } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  chosenScope,
  latestTurn,
  scopeKey,
  type TurnsByMessage,
  turnOf,
} from "@/features/session/panel/diffScope"

const turn = (messageId: string): TurnChanges => ({
  messageId,
  files: 1,
  additions: 1,
  deletions: 0,
})

const turns: TurnsByMessage = { first: turn("first"), second: turn("second") }

describe("which changes are shown", () => {
  it("follows the latest turn, and keeps one the human opened", () => {
    expect(latestTurn(turns)?.messageId).toBe("second")
    expect(chosenScope("last-turn", turns)).toEqual({ turn: "second" })
    expect(chosenScope("last-turn", { ...turns, third: turn("third") })).toEqual({ turn: "third" })
    expect(chosenScope({ turn: "first" }, turns)).toEqual({ turn: "first" })
  })

  it("falls back to the default when a rewind took the turn away", () => {
    expect(chosenScope({ turn: "gone" }, turns)).toBeUndefined()
    expect(chosenScope("last-turn", {})).toBeUndefined()
    expect(chosenScope(undefined, turns)).toBeUndefined()
  })

  it("names each scope for what is kept per scope", () => {
    expect(["uncommitted", "branch"].map((scope) => scopeKey(scope as "branch"))).toEqual([
      "uncommitted",
      "branch",
    ])
    expect(scopeKey({ turn: "first" })).toBe("turn:first")
    expect([turnOf("branch"), turnOf({ turn: "first" })]).toEqual([undefined, "first"])
  })
})
