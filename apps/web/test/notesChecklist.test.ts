import { describe, expect, it } from "vitest"
import { noteSegments, taskCounts, toggleTask } from "../src/features/notes/checklist.ts"

describe("notes checklist", () => {
  const text = "# Before merging\n- [ ] run the e2e suite\n  - [x] update the docs\nPlain line"

  it("splits notes into prose and tasks", () => {
    expect(noteSegments(text)).toEqual([
      { kind: "text", text: "# Before merging" },
      { kind: "task", line: 1, done: false, indent: 0, text: "run the e2e suite" },
      { kind: "task", line: 2, done: true, indent: 2, text: "update the docs" },
      { kind: "text", text: "Plain line" },
    ])
  })

  it("toggles one task and leaves the rest", () => {
    const toggled = toggleTask(text, 1)
    expect(toggled.split("\n")[1]).toBe("- [x] run the e2e suite")
    expect(toggleTask(toggled, 2).split("\n")[2]).toBe("  - [ ] update the docs")
    expect(toggleTask(text, 0)).toBe(text)
  })

  it("counts tasks", () => {
    expect(taskCounts(text)).toEqual({ done: 1, total: 2 })
  })
})
