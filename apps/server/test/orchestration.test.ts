import { assert, describe, it } from "@effect/vitest"
import type { ThreadGoal } from "@humanity/contracts"
import { Effect } from "effect"
import { advanceGoal, goalSignal } from "../src/services/goal.ts"
import { LiveOutput } from "../src/services/liveOutput.ts"
import { capabilitiesOf } from "../src/services/providerSession.ts"

describe("provider session capabilities", () => {
  for (const [provider, steering, pdf, nativeFork, reportsCost] of [
    ["claude-code", "inbox", true, false, true],
    ["codex", "native", false, true, false],
    ["kiro", "native", false, false, false],
    ["antigravity", "concurrent", true, true, false],
  ] as const) {
    it("only advertises available controls for " + provider, () => {
      const fixed = { pdf, nativeFork, reportsCost }
      assert.deepStrictEqual(capabilitiesOf(provider, { steering }), {
        ...fixed,
        steering: "none",
        stopTask: false,
      })
      assert.deepStrictEqual(
        capabilitiesOf(provider, {
          steering,
          steer: () => Effect.succeed("submitted" as const),
          stopTask: () => Effect.void,
        }),
        { ...fixed, steering, stopTask: true },
      )
    })
  }
})

describe("automatic goals", () => {
  const alone = { working: false, unread: false }
  const goal: ThreadGoal = {
    spec: { objective: "Finish", delegate: true, checks: false, maxTurns: 2 },
    status: "running",
    turns: 1,
  }
  it("requires a final explicit signal and stops at the turn limit", () => {
    assert.strictEqual(
      advanceGoal(goal, "GOAL_CONTINUE\nI need more input", alone).status,
      "paused",
    )
    const last = advanceGoal(goal, "Still working.\nGOAL_CONTINUE", alone)
    assert.strictEqual(last.turns, 2)
    assert.strictEqual(advanceGoal(last, "GOAL_CONTINUE", alone).status, "limit")
    assert.strictEqual(advanceGoal(last, "GOAL_COMPLETE", alone).status, "completed")
  })
  it("waits for its agents whatever it says, unless it asks for input", () => {
    const working = { working: true, unread: false }
    for (const reply of ["GOAL_COMPLETE", "GOAL_CONTINUE", "I opened two threads."])
      assert.deepStrictEqual(advanceGoal(goal, reply, working), { ...goal, status: "waiting" })
    assert.strictEqual(advanceGoal(goal, "GOAL_PAUSE", working).status, "paused")
  })
  it("reads the results of its agents before it can be done", () => {
    const unread = { working: false, unread: true }
    assert.deepStrictEqual(advanceGoal(goal, "GOAL_COMPLETE", unread), { ...goal, turns: 2 })
  })
  it("leaves a goal the human paused alone", () => {
    const paused = { ...goal, status: "paused" as const }
    assert.strictEqual(advanceGoal(paused, "GOAL_CONTINUE", alone), paused)
  })
  it("reads the signal through markdown, and only on the last line", () => {
    assert.strictEqual(goalSignal("Done.\n\n**GOAL_COMPLETE**"), "complete")
    assert.strictEqual(goalSignal("`GOAL_PAUSE`."), "pause")
    assert.isUndefined(goalSignal("I will end with GOAL_COMPLETE later"))
  })
})

describe("live output", () => {
  it("delivers independent tails on expand and reconnect without replay on each frame", () => {
    const out = new LiveOutput()
    const cursor = new Map<string, number>()
    const chunk = { _tag: "ToolOutputDelta" as const, toolUseId: "1", text: "abc" }
    out.append(chunk)
    out.append({ ...chunk, toolUseId: "2", text: "x".repeat(250000) })
    assert.deepStrictEqual(out.frame(cursor, "1"), [chunk])
    assert.deepStrictEqual(out.frame(cursor, "1"), [])
    out.append(chunk)
    assert.deepStrictEqual(out.frame(cursor, "1"), [chunk])
    const frame = out.frame(new Map())
    assert.strictEqual(frame[0]?.text, "abcabc")
    assert.strictEqual(frame[1]?.text.length, 200000)
  })
  it("restores the in-flight response on reconnect", () => {
    const out = new LiveOutput()
    out.observe({ _tag: "ThinkingDelta", text: "notes" })
    assert.strictEqual(out.snapshot().thinkingDraft, "notes")
    out.observe({ _tag: "TextDelta", text: "a" })
    out.observe({ _tag: "TextDelta", text: "b" })
    assert.deepStrictEqual(out.snapshot(), { draft: "ab", thinkingDraft: "" })
  })
})
