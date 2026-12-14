import { describe, expect, it } from "vitest"
import type { ChecksResult } from "@humanity/contracts"
import { checksSummary, resultsTone } from "../src/features/session/checks.ts"
import { suiteLinesOf } from "../src/features/tools/renderers/verify.tsx"

const result = (suite: string, outcome: ChecksResult["outcome"]): ChecksResult => ({
  suite,
  terminalId: null,
  command: suite,
  outcome,
  exitCode: outcome === "passed" ? 0 : 1,
  durationMs: 2_000,
  output: "",
})

describe("checks in the page", () => {
  it("sums up a run of several suites", () => {
    const results = [result("lint", "passed"), result("test", "failed")]
    expect(resultsTone(results)).toBe("failed")
    expect(checksSummary({ _tag: "done", results })).toBe("1 of 2 checks failed.")
    expect(checksSummary({ _tag: "done", results: [result("lint", "passed")] })).toBe(
      "lint passed in 2.0s.",
    )
    expect(checksSummary({ _tag: "running", suites: ["lint", "test"] })).toBe("Running 2 checks…")
  })

  it("reads run_checks's report back into suites", () => {
    expect(
      suiteLinesOf(
        [
          "typecheck passed in 12.3s: `npm run typecheck`",
          "",
          "test failed (exit 1) in 4.2s: `npm test`",
          "Output:",
          "  expected 2, got 3",
        ].join("\n"),
      ),
    ).toEqual([
      { suite: "typecheck", outcome: "passed", detail: "in 12.3s" },
      { suite: "test", outcome: "failed", detail: "(exit 1) in 4.2s" },
    ])
  })
})
