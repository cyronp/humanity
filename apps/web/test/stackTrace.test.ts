import { describe, expect, it } from "vitest"
import { isTrace, parseTrace } from "@/features/chat/stackTrace"

const shape = (text: string) =>
  parseTrace(text)?.map((entry) =>
    entry.kind === "library" ? `library ${entry.frames}` : entry.kind,
  )

describe("a stack trace", () => {
  it("folds library lines of a JavaScript error", () => {
    expect(
      shape(
        [
          "TypeError: Cannot read properties of undefined",
          "    at render (C:\\work\\src\\App.tsx:12:5)",
          "    at commit (C:\\work\\node_modules\\react-dom\\index.js:1:2)",
          "    at async node:internal/process/task_queues:95:5",
          "    at new Promise (<anonymous>)",
          "    at main (file:///C:/work/src/main.ts:3:1)",
        ].join("\n"),
      ),
    ).toEqual(["line", "frame", "library 3", "frame"])
  })

  it("keeps the source line under a Python frame", () => {
    const entries = parseTrace(
      [
        "Traceback (most recent call last):",
        '  File "app/main.py", line 4, in <module>',
        "    run()",
        '  File "/usr/lib/python3.12/site-packages/x.py", line 9, in run',
        "    raise ValueError",
        "ValueError: no",
      ].join("\n"),
    )
    expect(entries?.map((entry) => entry.kind)).toEqual(["line", "frame", "library", "line"])
    expect(entries?.[1]).toEqual({
      kind: "frame",
      lines: ['  File "app/main.py", line 4, in <module>', "    run()"],
    })
  })

  it("is not read into ordinary text", () => {
    expect(parseTrace("we meet at noon (sharp)\nat the office")).toBeUndefined()
    expect(isTrace("const a = 1\nconst b = 2")).toBe(false)
  })
})
