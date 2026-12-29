import type {
  ArenaBaseline,
  ArenaCandidateEvaluation,
  CompareRun,
  FileDiff,
  Session,
  SessionId,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  baselineSummary,
  collectCombinableFiles,
  evaluationHeadline,
  suiteStatusLabel,
  suiteTone,
} from "@/features/compare/arena"
import { compareRuns, runChanges } from "@/features/compare/compare"
import { foldRuns, renamedRun, runsOf, runsTitle } from "@/features/compare/runs"

const file = (filePath: string, lines: ReadonlyArray<string>): FileDiff =>
  ({
    filePath,
    kind: "modify",
    binary: false,
    hunks: [{ index: 1, oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines }],
  }) as unknown as FileDiff

const run = (files: ReadonlyArray<FileDiff> | null): CompareRun => ({
  session: {} as Session,
  diff: files === null ? null : { base: "abc", files },
  amount: {
    turns: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    costUsd: null,
  },
  workingMs: 0,
  lastMessage: null,
})

describe("compare runs", () => {
  it("asks for one run per model, each with the same effort", () => {
    expect(
      compareRuns(
        { provider: "claude-code", model: null },
        [
          { provider: "codex", model: "gpt-9" },
          { provider: "claude-code", model: "opus", accountId: "work" },
        ],
        "high",
      ),
    ).toEqual([
      { provider: "claude-code", effort: "high" },
      { provider: "codex", model: "gpt-9", effort: "high" },
      { provider: "claude-code", model: "opus", effort: "high", accountId: "work" },
    ])
  })

  it("adds up a run's changes", () => {
    expect(
      runChanges(run([file("a.ts", ["-old", "+new", "+more"]), file("b.ts", ["+b"])])),
    ).toEqual({ files: 2, added: 3, removed: 1 })
    expect(runChanges(run(null))).toBeUndefined()
  })
})

const thread = (id: string, more: Partial<Session> = {}): Session =>
  ({
    id,
    title: `Fix it · ${id}`,
    status: "idle",
    createdAt: `2026-01-01T00:00:0${id.length}Z`,
    groupId: "g",
    ...more,
  }) as unknown as Session

const ids = (sessions: ReadonlyArray<Session>) => sessions.map(({ id }) => id as string)

describe("runs as one thread", () => {
  it("folds the runs of a prompt into the one that wants you most", () => {
    const alone = thread("alone", { groupId: null })
    const [a, bb] = [thread("a"), thread("bb")]
    expect(ids(foldRuns([bb, alone, a]))).toEqual(["alone", "a"])
    expect(ids(foldRuns([a, thread("bb", { status: "running" }), alone]))).toEqual(["bb", "alone"])
    expect(
      ids(
        foldRuns([
          thread("a", { status: "running" }),
          thread("bb", { status: "waiting_for_human" }),
        ]),
      ),
    ).toEqual(["bb"])
    expect(ids(foldRuns([a, thread("bb", { unreadAt: "2026-01-02" })]))).toEqual(["bb"])
  })

  it("lets a kept run stand alone, and lists the ended ones by themselves", () => {
    const kept = thread("a")
    const ended = [thread("bb", { status: "ended" }), thread("ccc", { status: "ended" })]
    expect(ids(foldRuns([kept, ...ended]))).toEqual(["a", "bb", "ccc"])
    expect(ids(runsOf(kept, [kept, ...ended]))).toEqual(["a"])
  })

  it("keeps archived runs apart from open ones", () => {
    const [a, bb] = [thread("a"), thread("bb", { archivedAt: "2026-01-02" })]
    expect(ids(runsOf(a, [a, bb]))).toEqual(["a"])
    expect(ids(foldRuns([a, bb]))).toEqual(["a", "bb"])
  })

  it("names the runs by what their titles share, and keeps each model when renamed", () => {
    const runs = [{ title: "Fix a · b · opus" }, { title: "Fix a · b · gpt-5.5 high" }]
    expect(runsTitle(runs)).toBe("Fix a · b")
    expect(runsTitle([{ title: "Fix a · b" }])).toBe("Fix a · b")
    expect(runsTitle([{ title: "One · x" }, { title: "Two · x" }])).toBe("One · x")
    expect(renamedRun(runs[1]!, runs, "New")).toBe("New · gpt-5.5 high")
    expect(renamedRun({ title: "Fix a · b" }, [{ title: "Fix a · b" }], "New")).toBe("New")
  })
})

describe("arena presentation helpers", () => {
  it("labels suite comparisons relative to baseline", () => {
    expect(suiteStatusLabel("fixed")).toBe("Fixed")
    expect(suiteTone("fixed")).toBe("success")
    expect(suiteStatusLabel("regressed")).toBe("Regressed")
    expect(suiteTone("regressed")).toBe("destructive")
    expect(suiteStatusLabel("preexisting")).toBe("Baseline fail")
    expect(suiteTone("preexisting")).toBe("warning")
    expect(suiteStatusLabel("incomparable")).toBe("Incomparable")
  })

  it("summarizes baseline outcomes and candidate headlines", () => {
    const base: ArenaBaseline = {
      state: "completed",
      startedAt: "2026-01-01T00:00:00Z",
      endedAt: "2026-01-01T00:00:02Z",
      results: [
        {
          suite: "test",
          terminalId: null,
          command: "npm test",
          outcome: "failed",
          exitCode: 1,
          durationMs: 200,
          output: "",
        },
        {
          suite: "lint",
          terminalId: null,
          command: "npm run lint",
          outcome: "passed",
          exitCode: 0,
          durationMs: 100,
          output: "",
        },
      ],
      error: null,
    }
    expect(baselineSummary(base, 2)).toEqual({
      label: "Baseline 1 of 2 failing",
      tone: "warning",
    })
    expect(baselineSummary(undefined, 0)).toEqual({
      label: "No checks configured",
      tone: "muted",
    })

    const fixedEval: ArenaCandidateEvaluation = {
      state: "completed",
      comparability: "comparable",
      comparabilityNote: null,
      freshness: "current",
      baselineTestsPreserved: true,
      tamperedPaths: [],
      startedAt: "2026-01-01T00:00:02Z",
      endedAt: "2026-01-01T00:00:04Z",
      suites: [
        { suite: "test", baselineOutcome: "failed", candidate: null, comparison: "fixed" },
        { suite: "lint", baselineOutcome: "passed", candidate: null, comparison: "passed" },
      ],
      error: null,
    }
    expect(evaluationHeadline(fixedEval)).toEqual({
      label: "All passed (1 fixed)",
      tone: "success",
    })
    expect(
      evaluationHeadline({ ...fixedEval, comparability: "incomplete", state: "skipped" }),
    ).toEqual({ label: "Incomplete", tone: "warning" })
  })

  it("collects combinable files across open candidates and marks overlaps", () => {
    const a: CompareRun = {
      ...run([file("shared.ts", ["+a"]), file("only-a.ts", ["+1"])]),
      session: thread("s1") as Session,
    }
    const b: CompareRun = {
      ...run([file("shared.ts", ["-old", "+b"]), file("only-b.ts", ["+2"])]),
      session: thread("s2") as Session,
    }
    const ended: CompareRun = {
      ...run([file("ignored.ts", ["+x"])]),
      session: thread("s3", { status: "ended" }) as Session,
    }
    const files = collectCombinableFiles([a, b, ended])
    expect(files.map((item) => item.filePath)).toEqual(["only-a.ts", "only-b.ts", "shared.ts"])
    const shared = files.find((item) => item.filePath === "shared.ts")
    expect(shared?.sources.map((s) => s.sessionId)).toEqual(["s1" as SessionId, "s2" as SessionId])
  })
})
