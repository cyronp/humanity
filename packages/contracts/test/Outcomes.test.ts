import { describe, expect, it } from "vitest"
import {
  type Attempt,
  guessTaskCategory,
  ProjectId,
  type Selection,
  SessionId,
  successRange,
  summarizeOutcomes,
} from "../src/index.ts"

const attempt = (id: string, more: Partial<Attempt> = {}): Attempt => ({
  sessionId: SessionId.make(id),
  projectId: ProjectId.make("p1"),
  title: id,
  groupId: null,
  kind: "single",
  provider: "claude-code",
  model: "opus",
  effort: null,
  category: "backend",
  categoryEdited: false,
  submittedAt: "2026-01-01T00:00:00.000Z",
  first: "passed",
  firstAt: "2026-01-01T00:10:00.000Z",
  verifiedAt: "2026-01-01T00:10:00.000Z",
  waitingMs: 0,
  tokens: 100,
  costUsd: 1,
  excluded: false,
  requested: more.model ?? "opus",
  ...more,
})

const many = (prefix: string, passed: number, failed: number, more: Partial<Attempt> = {}) => [
  ...Array.from({ length: passed }, (_, index) => attempt(`${prefix}-p${index}`, more)),
  ...Array.from({ length: failed }, (_, index) =>
    attempt(`${prefix}-f${index}`, { first: "failed", verifiedAt: null, ...more }),
  ),
]

describe("summarizeOutcomes", () => {
  it("shows 7/9 first-pass successes and 1 incomplete", () => {
    const attempts = [
      ...many("a", 7, 0),
      attempt("fixed-1", { first: "failed", verifiedAt: "2026-01-01T01:00:00.000Z" }),
      attempt("fixed-2", { first: "failed", verifiedAt: "2026-01-01T02:00:00.000Z" }),
      attempt("incomplete", { first: "incomplete", verifiedAt: null, costUsd: null }),
    ]
    const [model] = summarizeOutcomes({ attempts, selections: [] }).models
    expect(model).toMatchObject({
      attempts: 10,
      passedFirst: 7,
      evaluated: 9,
      incomplete: 1,
      verified: 9,
      unfinished: 1,
      medianVerifiedMs: 600_000,
      costUsd: 9,
      costCoverage: 9,
    })
  })

  it("credits no model with handoffs, forks, combined patches, imports or duplicates", () => {
    const attempts = [
      attempt("one"),
      attempt("one"),
      attempt("mixed", { kind: "mixed" }),
      attempt("combined", { kind: "combined" }),
      attempt("forked", { kind: "forked" }),
      attempt("imported", { kind: "imported" }),
      attempt("left-out", { excluded: true }),
    ]
    const summary = summarizeOutcomes({ attempts, selections: [] })
    expect(summary.models).toHaveLength(1)
    expect(summary.models[0]?.attempts).toBe(1)
    expect(summary.separate).toEqual({
      mixed: 1,
      combined: 1,
      forked: 1,
      imported: 1,
      excluded: 1,
    })
  })

  it("counts a group once per model and keeps undone choices apart", () => {
    const run = (id: string, group: string, model: string) => attempt(id, { groupId: group, model })
    const attempts = [
      run("a1", "g1", "opus"),
      run("a2", "g1", "opus"),
      run("b1", "g1", "sonnet"),
      run("a3", "g2", "opus"),
      run("b2", "g2", "sonnet"),
    ]
    const selection = (groupId: string, more: Partial<Selection>): Selection => ({
      groupId,
      state: "single",
      sessionId: "a1",
      decidedAt: null,
      completed: groupId === "g1" ? ["a1", "a2", "b1"] : ["a3", "b2"],
      ...more,
    })
    const summary = summarizeOutcomes({
      attempts,
      selections: [selection("g1", {}), selection("g2", { state: "undone", sessionId: "a3" })],
    })
    const opus = summary.models.find((each) => each.model === "opus")
    const sonnet = summary.models.find((each) => each.model === "sonnet")
    expect([opus?.chosen, opus?.comparedGroups]).toEqual([1, 1])
    expect([sonnet?.chosen, sonnet?.comparedGroups]).toEqual([0, 1])
    expect(summary.decisions).toEqual({ single: 1, combined: 0, undone: 1, undecided: 0 })
  })

  it("filters by category and time", () => {
    const attempts = [
      attempt("old", { submittedAt: "2025-01-01T00:00:00.000Z" }),
      attempt("web", { category: "frontend" }),
      attempt("now"),
    ]
    const summary = summarizeOutcomes(
      { attempts, selections: [] },
      { category: "backend", from: "2025-12-01T00:00:00.000Z" },
    )
    expect(summary.models[0]?.sessions).toEqual(["now"])
  })
})

describe("helpers", () => {
  it("narrows with more samples", () => {
    const few = successRange(3, 3)
    const lots = successRange(30, 30)
    expect(few.low).toBeLessThan(lots.low)
    expect(successRange(0, 0)).toEqual({ low: 0, high: 1 })
  })

  it("guesses a category from the prompt", () => {
    expect(guessTaskCategory("Fix the crash when the error is empty")).toBe("debugging")
    expect(guessTaskCategory("Make the button in the dialog responsive")).toBe("frontend")
    expect(guessTaskCategory("Hello")).toBe("other")
  })
})
