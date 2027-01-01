import { describe, expect, it } from "vitest"
import type { CheckRun, ChecksResult } from "@humanity/contracts"
import { checkRows, evidenceLabel, verified } from "../src/features/session/checkHistory.ts"

const suites = ["lint", "test"].map((name) => ({ name, command: "private command", autoRun: true }))

const run = (outcome: ChecksResult["outcome"], options: Partial<CheckRun> = {}): CheckRun => ({
  id: "run",
  messageId: "turn",
  state: "completed",
  trigger: "agent",
  startedAt: "2026-01-01T12:00:00Z",
  endedAt: "2026-01-01T12:01:00Z",
  revision: { head: "abc", fingerprint: "123" },
  freshness: "current",
  suites: [
    {
      name: "lint",
      definitionChanged: false,
      result: {
        suite: "lint",
        command: "private command",
        output: "private output",
        outcome,
        durationMs: 123,
        exitCode: outcome === "passed" ? 0 : 1,
        terminalId: null,
      },
    },
  ],
  ...options,
})

describe("check history", () => {
  it("uses the latest attempt per suite and preserves retries", () => {
    const [lint, test] = checkRows([run("failed"), run("passed")], suites)
    expect(lint?.attempts.map(evidenceLabel)).toEqual(["Failed", "Passed"])
    expect(verified(lint!.latest!)).toBe(false)
    expect(verified(lint!.attempts[1]!)).toBe(true)
    expect(evidenceLabel(test?.latest)).toBe("Never run")
  })

  it("never credits an uncertain or outdated pass", () => {
    const passed = run("passed")
    for (const attempt of [
      run("passed", { freshness: "unknown" }),
      run("passed", { freshness: "outdated" }),
      run("passed", { state: "interrupted" }),
      run("passed", { state: "running" }),
      run("passed", {
        suites: passed.suites.map((suite) => ({ ...suite, definitionChanged: true })),
      }),
      run("untracked"),
      run("timeout"),
    ]) {
      const latest = checkRows([attempt], suites)[0]!.latest!
      expect(verified(latest)).toBe(false)
      expect(evidenceLabel(latest)).not.toBe("Passed")
    }
  })
})
