import { assert, describe, it } from "@effect/vitest"
import type { ChecksResult } from "@humanity/contracts"
import { Effect } from "effect"
import type { ToolPermissionRequest } from "../src/agent/AgentRunner.ts"
import { describeFindings, makeCheckTools } from "../src/checks/agentTools.ts"

const suites = [
  { name: "lint", command: "npm run lint", autoRun: true },
  { name: "test", command: "npm test", autoRun: true },
]

const passed = (suite: string): ChecksResult => ({
  suite,
  terminalId: "t1",
  command: suite,
  outcome: "passed",
  exitCode: 0,
  durationMs: 1_000,
  output: "",
})

const tools = (autonomy: "ask" | "auto", allow = true) => {
  const asked: Array<ToolPermissionRequest> = []
  const ran: Array<ReadonlyArray<string>> = []
  const call = makeCheckTools({
    suites: Effect.succeed(suites),
    run: (chosen) => {
      ran.push(chosen.map((suite) => suite.name))
      return Effect.succeed(chosen.map((suite) => passed(suite.name)))
    },
    scan: () => Effect.succeed([]),
    autonomy: Effect.succeed(autonomy),
    decide: (request) => {
      asked.push(request)
      return Effect.succeed(
        allow
          ? { behavior: "allow" as const, updatedInput: {} }
          : { behavior: "deny" as const, message: "Not now." },
      )
    },
  })
  return { call, asked, ran }
}

describe("run_checks", () => {
  it.effect("runs every suite, or the one named, without asking outside Ask me", () =>
    Effect.gen(function* () {
      const { call, asked, ran } = tools("auto")
      const all = yield* call("run_checks", {})
      assert.isFalse(all.isError)
      assert.include(all.text, "lint passed in 1.0s")
      yield* call("run_checks", { suite: "test" })
      assert.deepStrictEqual(ran, [["lint", "test"], ["test"]])
      assert.lengthOf(asked, 0)
      const unknown = yield* call("run_checks", { suite: "e2e" })
      assert.isTrue(unknown.isError)
      assert.include(unknown.text, "lint, test")
    }),
  )

  it.effect("asks first in a thread that asks, and runs nothing when denied", () =>
    Effect.gen(function* () {
      const { call, asked, ran } = tools("ask", false)
      const denied = yield* call("run_checks", {}, "toolu_1")
      assert.isTrue(denied.isError)
      assert.include(denied.text, "Not now.")
      assert.strictEqual(asked[0]?.toolName, "RunChecks")
      assert.strictEqual(asked[0]?.toolUseId, "toolu_1")
      assert.lengthOf(ran, 0)
    }),
  )
})

describe("scan_secrets", () => {
  it("lists findings masked, or says none were found", () => {
    assert.strictEqual(
      describeFindings("unpushed", []),
      "No secrets found in the commits not pushed yet.",
    )
    const text = describeFindings("uncommitted", [
      { file: ".env", line: 2, kind: "AWS access key", excerpt: "AKIA…MPLE" },
    ])
    assert.include(text, "1 possible secret in the uncommitted changes:")
    assert.include(text, "- .env:2 AWS access key: AKIA…MPLE")
  })
})
