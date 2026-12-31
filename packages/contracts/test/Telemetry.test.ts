import { describe, expect, it } from "vitest"
import { activityOf, ciStateOf, overlappingFiles, progressOf } from "../src/domain/Telemetry.ts"

describe("thread telemetry", () => {
  it("names what a tool call is doing in a few words", () => {
    expect(activityOf("Edit", { file_path: "C:\\repo\\src\\SessionService.ts" })).toBe(
      "Editing SessionService.ts",
    )
    expect(activityOf("Bash", { command: "npm test -- --run\nnpm run lint" })).toBe(
      "Running npm test -- --run",
    )
    expect(activityOf("ApplyPatch", { changes: [{ path: "a.ts" }, { path: "b.ts" }] })).toBe(
      "Editing 2 files",
    )
    expect(activityOf("mcp__humanity__run_checks", {})).toBe("Running checks")
    expect(activityOf("mcp__humanity__terminal_send", {})).toBe("Using the terminal")
    expect(activityOf("mcp__linear__create_issue", {})).toBe("Using linear · create_issue")
    expect(activityOf("Grep", { pattern: "x" })).toBe("Searching the code")
  })

  it("counts a checklist only while a step is left", () => {
    const step = (id: string, status: "pending" | "in_progress" | "completed") =>
      ({ id, text: `Step ${id}`, status }) as const
    const list = (...items: ReadonlyArray<ReturnType<typeof step>>) => ({ items, updatedAt: "" })
    expect(progressOf(null)).toBeNull()
    expect(progressOf(list(step("1", "completed"), step("2", "in_progress")))).toEqual({
      done: 1,
      total: 2,
      step: "Step 2",
    })
    expect(progressOf(list(step("1", "completed")))).toBeNull()
  })

  it("sums checks into one state", () => {
    expect(ciStateOf([])).toBeNull()
    expect(ciStateOf(["success", "skipped"])).toBe("passing")
    expect(ciStateOf(["success", "running"])).toBe("pending")
    expect(ciStateOf(["running", "failure"])).toBe("failing")
  })

  it("finds the files two threads both changed", () => {
    expect(overlappingFiles(["a.ts", "b.ts", "c.ts"], ["c.ts", "a.ts", "z.ts"])).toEqual([
      "a.ts",
      "c.ts",
    ])
  })
})
