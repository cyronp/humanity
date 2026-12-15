import { describe, expect, it } from "vitest"
import { symbolsInFile } from "../src/domain/Symbols.ts"

describe("symbolsInFile", () => {
  it("lists each definition with its line", () => {
    const source = [
      "import { x } from './x'",
      "export interface Range { from: Date }",
      "",
      "export function rangeOf(days: number) {",
      "  const MAX_DAYS = 90",
      "}",
      "class ReportsPage {}",
    ].join("\n")
    expect(symbolsInFile(source)).toEqual([
      { name: "Range", kind: "interface", line: 2 },
      { name: "rangeOf", kind: "function", line: 4 },
      { name: "MAX_DAYS", kind: "constant", line: 5 },
      { name: "ReportsPage", kind: "class", line: 7 },
    ])
  })
})
