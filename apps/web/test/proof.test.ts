import { describe, expect, it } from "vitest"
import type { CheckRun, ChecksResult, ProofOfWork } from "@humanity/contracts"
import { evidenceLabel, proofMarkdown, proofRows, verified } from "../src/features/session/proof.ts"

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

const report = (...runs: CheckRun[]): ProofOfWork => ({
  checkedAt: "2026-01-01T12:10:00Z",
  runs,
  requirements: [],
})

describe("proof of work", () => {
  it("uses the latest attempt per suite and preserves retries", () => {
    const [lint, test] = proofRows(report(run("failed"), run("passed")), suites)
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
      const latest = proofRows(report(attempt), suites)[0]!.latest!
      expect(verified(latest)).toBe(false)
      expect(evidenceLabel(latest)).not.toBe("Passed")
    }
  })

  it("includes gaps in the draft and leaves out commands, logs and local paths", () => {
    const text = proofMarkdown(report(run("passed", { freshness: "outdated" })), suites)
    expect(text).toContain("Passed · Outdated")
    expect(text).toContain("test — Never run")
    expect(text).not.toContain("private")
    const summary = proofMarkdown(
      {
        ...report(run("passed")),
        requirements: [
          {
            id: "abc",
            text: "private requirement",
            suite: "lint",
            imageId: null,
            reviewedAt: null,
            review: "pending",
          },
        ],
      },
      suites,
    )
    expect(summary).toContain("Needs review · lint · Passed")
    expect(summary).not.toContain("private")
    expect(proofMarkdown(report(run("failed")), suites)).toContain("lint — Failed")
  })
})
