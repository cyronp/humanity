import type { MergeSimulation, ProjectId } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  buildInvestigationDraft,
  causeLabel,
  excludedUncommittedSummary,
  reorderBranches,
  simulationStatusLabel,
} from "@/features/merge-simulator/helpers"

const baseSim = (patch: Partial<MergeSimulation> = {}): MergeSimulation => ({
  id: "sim-1",
  projectId: "proj-1" as ProjectId,
  targetBranch: "main",
  targetCommit: "1111111111111111",
  targetUncommittedFiles: ["notes.txt"],
  branches: [
    { branch: "feat/a", commit: "2222222222222222", sessionId: null, uncommittedFiles: [] },
    {
      branch: "feat/b",
      commit: "3333333333333333",
      sessionId: null,
      uncommittedFiles: ["draft.ts"],
    },
  ],
  status: "checks_failed",
  stale: false,
  movedBranches: [],
  steps: [
    {
      branch: "feat/a",
      commit: "2222222222222222",
      outcome: "merged",
      conflictingFiles: [],
      detail: null,
    },
    {
      branch: "feat/b",
      commit: "3333333333333333",
      outcome: "merged",
      conflictingFiles: [],
      detail: null,
    },
  ],
  baseline: [],
  suites: [
    {
      suite: "typecheck",
      result: {
        suite: "typecheck",
        terminalId: null,
        command: "npm run typecheck",
        outcome: "failed",
        exitCode: 2,
        durationMs: 400,
        output: "TS2305: Module './api' has no exported member 'greet'",
      },
      cause: "combination_only",
      baselineOutcome: "passed",
      individualOutcomes: [
        { branch: "feat/a", outcome: "passed" },
        { branch: "feat/b", outcome: "passed" },
      ],
    },
  ],
  combinations: [
    {
      id: "c1",
      branches: ["feat/a", "feat/b"],
      kind: "full",
      status: "checks_failed",
      steps: [],
      suites: [],
      error: null,
      startedAt: "2026-01-01T00:00:00Z",
      endedAt: "2026-01-01T00:00:02Z",
    },
    {
      id: "c2",
      branches: ["feat/a"],
      kind: "narrowed",
      status: "passed",
      steps: [],
      suites: [],
      error: null,
      startedAt: "2026-01-01T00:00:02Z",
      endedAt: "2026-01-01T00:00:03Z",
    },
  ],
  error: null,
  startedAt: "2026-01-01T00:00:00Z",
  endedAt: "2026-01-01T00:00:02Z",
  ...patch,
})

describe("merge simulator UI helpers", () => {
  it("reorders branches safely within bounds", () => {
    expect(reorderBranches(["a", "b", "c"], 1, "up")).toEqual(["b", "a", "c"])
    expect(reorderBranches(["a", "b", "c"], 1, "down")).toEqual(["a", "c", "b"])
    expect(reorderBranches(["a", "b"], 0, "up")).toEqual(["a", "b"])
    expect(reorderBranches(["a", "b"], 1, "down")).toEqual(["a", "b"])
  })

  it("summarizes excluded uncommitted files across target and selected branches", () => {
    expect(excludedUncommittedSummary(baseSim())).toEqual([
      { branch: "main", files: ["notes.txt"] },
      { branch: "feat/b", files: ["draft.ts"] },
    ])
  })

  it("builds an editable investigation draft with combination-only check failure details", () => {
    expect(simulationStatusLabel("checks_failed")).toBe("Checks failed")
    expect(causeLabel("combination_only")).toBe("Failed only in combination")
    const draft = buildInvestigationDraft(baseSim())
    expect(draft).toContain("`main` (11111111)")
    expect(draft).toContain("1. `feat/a` (22222222)")
    expect(draft).toContain("2. `feat/b` (33333333)")
    expect(draft).toContain("Failed only in combination")
    expect(draft).toContain("TS2305")
    expect(draft).toContain("feat/a + feat/b: Checks failed")
    expect(draft).toContain("without modifying the original branch tips")
  })

  it("includes conflicting files in the investigation draft when Git conflicts occur", () => {
    const draft = buildInvestigationDraft(
      baseSim({
        status: "conflict",
        suites: [],
        steps: [
          {
            branch: "feat/a",
            commit: "22222222",
            outcome: "merged",
            conflictingFiles: [],
            detail: null,
          },
          {
            branch: "feat/b",
            commit: "33333333",
            outcome: "conflict",
            conflictingFiles: ["src/api.ts"],
            detail: "Conflicting files: src/api.ts",
          },
        ],
      }),
    )
    expect(draft).toContain("Git conflict while merging `feat/b`")
    expect(draft).toContain("- `src/api.ts`")
  })
})
