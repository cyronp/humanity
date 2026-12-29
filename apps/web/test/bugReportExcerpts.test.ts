import type { ChecksResult } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  checksReport,
  codePlaces,
  excerptOf,
  pageReport,
} from "../src/features/bug-report/excerpts.ts"

describe("codePlaces", () => {
  it("finds the project's own files, once, however they are written", () => {
    const text = [
      "C:\\work\\app\\src\\range.ts:12:3 - error TS2322",
      "    at rangeOf (src/range.ts:12:3)",
      "    at http://localhost:5173/src/Page.tsx?t=123:8:1",
      "    at run (node_modules/vitest/index.js:1:1)",
      "    at (/usr/lib/x.js:4:4)",
    ].join("\n")
    expect(codePlaces(text, "C:\\work\\app")).toEqual([
      { path: "src/range.ts", line: 12 },
      { path: "src/Page.tsx", line: 8 },
    ])
  })

  it("finds nothing in plain words", () => {
    expect(codePlaces("It failed at 12:30.")).toEqual([])
  })
})

describe("excerptOf", () => {
  const content = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join("\n")

  it("shows the lines around the place and points at it", () => {
    const text = excerptOf({ path: "a.ts", line: 10 }, content) ?? ""
    expect(text).toContain("> 10  line 10")
    expect(text).toContain("line 6")
    expect(text).not.toContain("line 5\n")
  })

  it("gives nothing for a line the file no longer has", () => {
    expect(excerptOf({ path: "a.ts", line: 99 }, content)).toBeUndefined()
  })
})

describe("reports", () => {
  const result = (suite: string, outcome: ChecksResult["outcome"]): ChecksResult => ({
    suite,
    terminalId: null,
    command: `npm run ${suite}`,
    outcome,
    exitCode: 1,
    durationMs: 1,
    output: `${suite} output`,
  })

  it("start from the checks that failed", () => {
    const report = checksReport([result("lint", "passed"), result("test", "failed")])
    expect(report).toMatchObject({ title: "test fails", steps: "1. Run `npm run test`" })
    expect(report.errors).toContain("test output")
    expect(report.errors).not.toContain("lint output")
  })

  it("start from a page, with no errors to claim when there are none", () => {
    const report = pageReport("http://localhost:3000/", "1440×900", [])
    expect(report).toEqual({
      title: "",
      steps: "1. Open http://localhost:3000/",
      page: "http://localhost:3000/, 1440×900",
    })
  })
})
