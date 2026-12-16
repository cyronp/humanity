import { describe, expect, it } from "vitest"
import {
  CHECKS_MESSAGE_LINES,
  type ChecksResult,
  checkSuitesOf,
  checksMessage,
  checksOverview,
  checksReportForAgent,
  gitCommandIn,
} from "../src/index.ts"

const result = (output: string, overrides: Partial<ChecksResult> = {}): ChecksResult => ({
  suite: "test",
  terminalId: "t1",
  command: "npm test",
  outcome: "failed",
  exitCode: 2,
  durationMs: 4_210,
  output,
  ...overrides,
})

describe("checksMessage", () => {
  it("names each failed suite with its command and exit code and quotes its output", () => {
    const message = checksMessage([
      result("", { suite: "lint", outcome: "passed", exitCode: 0 }),
      result("FAIL a.test.ts\nexpected 1\n"),
    ])
    expect(message).toBe(
      [
        "1 check failed.",
        "",
        "`test` failed (exit code 2): `npm test`",
        "Its output:",
        "```",
        "FAIL a.test.ts",
        "expected 1",
        "```",
        "",
        "Fix what fails, then run the checks again.",
      ].join("\n"),
    )
  })

  it("keeps the last lines of a long output, in a fence its backticks cannot close", () => {
    const lines = Array.from({ length: CHECKS_MESSAGE_LINES + 5 }, (_, index) => `line ${index}`)
    const message = checksMessage([result(`${lines.join("\n")}\n\`\`\`\`js`)])
    expect(message).toContain(`Its last ${CHECKS_MESSAGE_LINES} lines of output:`)
    expect(message).not.toContain("line 5\n")
    expect(message).toContain("`````\n")
  })
})

describe("check suites", () => {
  it("uses the named suites, else the old script as one suite", () => {
    expect(
      checkSuitesOf({
        checks: [
          { name: "lint", command: "npm run lint", autoRun: true },
          { name: "empty", command: "  \n", autoRun: true },
        ],
        checkScript: "npm test",
      }),
    ).toEqual([{ name: "lint", command: "npm run lint", autoRun: true }])
    expect(checkSuitesOf({ checks: [], checkScript: "npm run lint\n\nnpm test\n" })).toEqual([
      { name: "checks", command: "npm run lint && npm test", autoRun: true },
    ])
    expect(checkSuitesOf({ checks: [], checkScript: null })).toEqual([])
  })

  it("sums up a run in a line and reports failures with their tail", () => {
    const results = [
      result("", { suite: "typecheck", outcome: "passed", exitCode: 0, durationMs: 12_300 }),
      result("expected 2, got 3"),
    ]
    expect(checksOverview(results)).toBe("typecheck passed in 12.3s · test failed (exit 2) in 4.2s")
    expect(checksReportForAgent(results)).toBe(
      [
        "typecheck passed in 12.3s: `npm test`",
        "",
        "test failed (exit 2) in 4.2s: `npm test`",
        "Output:",
        "  expected 2, got 3",
      ].join("\n"),
    )
  })
})

describe("git commands in a shell command", () => {
  it("finds a commit or a push anywhere in the line", () => {
    expect(gitCommandIn('git commit -m "x"')).toBe("commit")
    expect(gitCommandIn("npm test && git -C app push origin HEAD")).toBe("push")
    expect(gitCommandIn("git --no-pager commit --amend")).toBe("commit")
    expect(gitCommandIn("git status")).toBeUndefined()
    expect(gitCommandIn("echo legit commit")).toBeUndefined()
  })
})
