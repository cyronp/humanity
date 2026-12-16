import { describe, expect, it } from "vitest"
import { activityOf, ciStateOf, overlappingFiles } from "../src/domain/Telemetry.ts"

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
