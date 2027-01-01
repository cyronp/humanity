import type { MergeCheck, MergeStep, ProjectId } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  conflictDraft,
  conflictOf,
  filesLeftOut,
  reorderBranches,
} from "@/features/merge-check/mergeCheck"

const step = (branch: string, more: Partial<MergeStep> = {}): MergeStep => ({
  branch,
  commit: "2222222222222222",
  uncommittedFiles: [],
  outcome: "merged",
  conflictingFiles: [],
  detail: null,
  ...more,
})

const check = (...steps: ReadonlyArray<MergeStep>): MergeCheck => ({
  projectId: "proj-1" as ProjectId,
  targetBranch: "main",
  targetCommit: "1111111111111111",
  targetUncommittedFiles: ["notes.txt"],
  steps,
})

describe("trying a merge", () => {
  it("reorders branches within bounds", () => {
    expect(reorderBranches(["a", "b", "c"], 1, "up")).toEqual(["b", "a", "c"])
    expect(reorderBranches(["a", "b", "c"], 1, "down")).toEqual(["a", "c", "b"])
    expect(reorderBranches(["a", "b"], 0, "up")).toEqual(["a", "b"])
    expect(reorderBranches(["a", "b"], 1, "down")).toEqual(["a", "b"])
  })

  it("counts what was not committed, on the target and on each branch", () => {
    expect(filesLeftOut(check(step("a"), step("b", { uncommittedFiles: ["draft.ts"] })))).toEqual([
      "notes.txt",
      "draft.ts",
    ])
  })

  it("tells the agent which branch conflicts, and where", () => {
    const failed = check(
      step("feat/a"),
      step("feat/b", { outcome: "conflict", conflictingFiles: ["src/api.ts"] }),
      step("feat/c", { outcome: "skipped" }),
    )
    expect(conflictOf(failed)?.branch).toBe("feat/b")
    expect(conflictOf(check(step("feat/a")))).toBeUndefined()
    const draft = conflictDraft(failed)
    expect(draft).toContain("`main` (11111111)")
    expect(draft).toContain("2. `feat/b` (22222222)")
    expect(draft).toContain("The conflict comes with `feat/b`:\n- `src/api.ts`")
    expect(draft).toContain("leave the branches as they are")
  })
})
