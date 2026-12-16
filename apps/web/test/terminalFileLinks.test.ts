import { describe, expect, it } from "vitest"
import { findFileLinks, pathInFolder } from "../src/features/terminal/fileLinks.ts"

const found = (text: string) =>
  findFileLinks(text).map(({ path, line, column }) => ({ path, line, column }))

describe("file links in a terminal", () => {
  it("finds TypeScript, ESLint and Vitest locations", () => {
    expect(found("src/reports/range.ts(18,32): error TS2322: Type 'string'")).toEqual([
      { path: "src/reports/range.ts", line: 18, column: 32 },
    ])
    expect(found(" ❯ src/reports/range.test.ts:18:32")).toEqual([
      { path: "src/reports/range.test.ts", line: 18, column: 32 },
    ])
    expect(found("C:\\code\\acme\\src\\app.tsx:4:1  error  'x' is unused")).toEqual([
      { path: "C:\\code\\acme\\src\\app.tsx", line: 4, column: 1 },
    ])
  })

  it("finds Rust, Go and Python locations", () => {
    expect(found("  --> src/main.rs:12:5")).toEqual([{ path: "src/main.rs", line: 12, column: 5 }])
    expect(found("./handler.go:40: undefined: x")).toEqual([
      { path: "./handler.go", line: 40, column: null },
    ])
    expect(found('  File "app/views.py", line 27, in index')).toEqual([
      { path: "app/views.py", line: 27, column: null },
    ])
  })

  it("leaves out addresses, times and versions", () => {
    expect(found("listening on http://localhost:5173/ at 12:30:01")).toEqual([])
    expect(found("node v22.11.0:1")).toEqual([])
  })

  it("places a path in the thread's folder", () => {
    expect(pathInFolder("src/a.ts", "C:/w/s/packages/ui", "C:/w/s")).toBe("packages/ui/src/a.ts")
    expect(pathInFolder("../b.ts", "C:/w/s/packages/ui", "C:/w/s")).toBe("packages/b.ts")
    expect(pathInFolder("C:\\w\\s\\src\\a.ts", "C:/w/s", "C:/w/s")).toBe("src/a.ts")
    expect(pathInFolder("/etc/hosts.txt", "/w/s", "/w/s")).toBe("/etc/hosts.txt")
  })
})
