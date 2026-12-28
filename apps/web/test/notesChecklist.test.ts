import { describe, expect, it } from "vitest"
import {
  addTasks,
  noteSegments,
  replaceLines,
  setTaskText,
  taskCounts,
  toggleTask,
} from "../src/features/notes/checklist.ts"

describe("notes checklist", () => {
  const text = "# Before merging\n- [ ] run the e2e suite\n  - [x] update the docs\nPlain line"

  it("splits notes into prose and tasks", () => {
    expect(noteSegments(text)).toEqual([
      { kind: "text", line: 0, count: 1, text: "# Before merging" },
      { kind: "task", line: 1, done: false, indent: 0, text: "run the e2e suite" },
      { kind: "task", line: 2, done: true, indent: 2, text: "update the docs" },
      { kind: "text", line: 3, count: 1, text: "Plain line" },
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

  it("leaves out the blank lines around prose, and keeps those inside it", () => {
    expect(noteSegments("\n\none\n\ntwo\n\n- [ ] task\n")).toEqual([
      { kind: "text", line: 2, count: 3, text: "one\n\ntwo" },
      { kind: "task", line: 6, done: false, indent: 0, text: "task" },
    ])
  })

  it("replaces and removes lines", () => {
    expect(replaceLines("a\nb\nc", 1, 1, "x\ny")).toBe("a\nx\ny\nc")
    expect(replaceLines("a\nb\nc", 1, 1, null)).toBe("a\nc")
  })

  it("changes a task's words and keeps its tick and indent", () => {
    expect(setTaskText(text, 2, "write\nthe docs").split("\n")[2]).toBe("  - [x] write the docs")
    expect(setTaskText(text, 3, "nothing")).toBe(text)
  })

  it("adds a task for each line written or pasted", () => {
    expect(addTasks("", "one")).toBe("- [ ] one")
    expect(addTasks("- [x] one\n\n", "two\n\n- three\n- [x] four")).toBe(
      "- [x] one\n- [ ] two\n- [ ] three\n- [x] four",
    )
    expect(addTasks("kept\n", "  ")).toBe("kept\n")
  })
})
