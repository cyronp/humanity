import { assert, describe, it } from "@effect/vitest"
import { SessionId, VISUAL_TOOL_NAMES } from "@humanity/contracts"
import { Effect } from "effect"
import { describeCall } from "../src/agent/handoff.ts"
import { lastReply } from "../src/agent/threadResult.ts"
import { showVisual, VISUAL_TOOL_DEFINITIONS } from "../src/agent/visualTools.ts"
import { answerMcp } from "../src/mcp/HumanityMcp.ts"

const chart = {
  title: "First load",
  type: "line",
  labels: ["Mon", "Tue"],
  series: [{ name: "p50", values: [980, 412] }],
  unit: "ms",
  source: "npm run bench",
}

const request = (method: string, params?: unknown) => ({ jsonrpc: "2.0", id: 1, method, params })

describe("the visual tools", () => {
  it("defines the tools the contracts name", () => {
    assert.deepStrictEqual(
      VISUAL_TOOL_DEFINITIONS.map((tool) => tool.name),
      [...VISUAL_TOOL_NAMES],
    )
  })

  it.effect("tells the agent the human sees it, or what to fix", () =>
    Effect.gen(function* () {
      const shown = yield* showVisual("show_chart", chart)
      assert.isFalse(shown.isError)
      assert.include(shown.text, '"First load"')
      const refused = yield* showVisual("show_chart", { ...chart, labels: ["Mon"] })
      assert.isTrue(refused.isError)
      assert.include(refused.text, "Nothing was shown")
      assert.include(refused.text, "show_chart again")
    }),
  )

  it.effect("are offered only while the human leaves them on", () =>
    Effect.gen(function* () {
      const call = request("tools/call", { name: "show_chart", arguments: chart })
      const on = yield* answerMcp({ visuals: showVisual }, call)
      assert.include(JSON.stringify(on.body), "First load")
      const off = yield* answerMcp({}, call)
      assert.include(JSON.stringify(off.body), "Unknown tool: show_chart")
      const listed = yield* answerMcp({}, request("tools/list"))
      assert.notInclude(JSON.stringify(listed.body), "show_chart")
    }),
  )

  it("reach another agent as what they showed", () => {
    assert.strictEqual(
      describeCall("mcp__humanity__show_chart", chart),
      "Showed the human a chart: **First load** | | p50 | | --- | --- | | Mon | 980 ms | | Tue | 412 ms | Source: npm run bench",
    )
    const reply = lastReply([
      {
        id: "a1",
        sessionId: SessionId.make("s1"),
        createdAt: "2026-12-23T10:00:00.000Z",
        content: {
          _tag: "assistant",
          parentToolUseId: null,
          blocks: [
            { _tag: "text", text: "It is faster." },
            {
              _tag: "tool_use",
              toolUseId: "t1",
              toolName: "mcp__humanity__show_chart",
              input: chart,
            },
          ],
        },
      },
    ])
    assert.match(reply, /^It is faster\.\n\n\*\*First load\*\*/)
  })
})
