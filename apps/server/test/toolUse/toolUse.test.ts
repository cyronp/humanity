import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { type Step, TOOL_USE_CASES } from "./cases.ts"
import { grade } from "./grade.ts"
import { makeWorld, schemaProblem, type World } from "./world.ts"

/** An agent reads a handful of results, so the tool has to be near the top. */
const FOUND_WITHIN = 5

const replay = (world: World, steps: ReadonlyArray<Step>) =>
  Effect.gen(function* () {
    const listed = yield* world.listed
    for (const { tool, input, search } of steps) {
      if (!world.has(tool)) {
        world.note(tool, input)
        continue
      }
      if (listed.includes(tool)) {
        yield* world.call(tool, input)
        continue
      }
      assert.isDefined(search, `${tool} is not listed up front, so the step needs a search`)
      const found = (yield* world.search(search ?? "")).slice(0, FOUND_WITHIN)
      assert.include(found, tool, `"${search}" finds ${found.join(", ")}`)
      yield* world.callDeferred(tool, input)
    }
    return world.calls
  })

const OWN_TOOLS = ["Bash", "Read", "Edit", "Write"]

describe("how agents use Humanity's tools", () => {
  it("has one case for each id", () => {
    const ids = TOOL_USE_CASES.map((each) => each.id)
    assert.strictEqual(new Set(ids).size, ids.length)
  })

  for (const each of TOOL_USE_CASES) {
    it.effect(`${each.id}: the right way works, and the wrong one is caught`, () =>
      Effect.gen(function* () {
        const right = makeWorld(each.replies)
        const named = [
          ...each.right,
          ...each.wrong,
          ...(each.expect.calls ?? []),
          ...(each.expect.never ?? []),
        ]
        for (const { tool } of named) {
          assert.isTrue(right.has(tool) || OWN_TOOLS.includes(tool), `There is no tool ${tool}`)
        }
        for (const tool of Object.keys(each.replies ?? {})) assert.isTrue(right.has(tool), tool)

        const calls = yield* replay(right, each.right)
        assert.deepStrictEqual(
          calls.filter((call) => call.failed),
          [],
        )
        assert.deepStrictEqual(grade(calls, each.expect, right.has), [])

        const wrong = makeWorld(each.replies)
        assert.isNotEmpty(grade(yield* replay(wrong, each.wrong), each.expect, wrong.has))
      }),
    )
  }

  it("needs the calls in order, and only those that worked", () => {
    const has = () => true
    const call = (tool: string, failed = false) => ({ tool, input: {}, failed })
    const expected = { calls: [{ tool: "a" }, { tool: "b" }] }
    assert.deepStrictEqual(grade([call("a"), call("x"), call("b")], expected, has), [])
    assert.deepStrictEqual(grade([call("b"), call("a")], expected, has), ["It never called b."])
    assert.deepStrictEqual(grade([call("a", true), call("b")], expected, has), [
      "It never called a.",
    ])
  })

  it("refuses arguments a tool's schema does not take", () => {
    const schema = {
      type: "object",
      properties: { n: { type: "integer" }, kind: { type: "string", enum: ["a", "b"] } },
      required: ["n"],
      additionalProperties: false,
    }
    assert.isUndefined(schemaProblem(schema, { n: 1, kind: "a" }))
    assert.strictEqual(schemaProblem(schema, {}), "input.n is missing")
    assert.strictEqual(schemaProblem(schema, { n: 1.5 }), "input.n is not a whole number")
    assert.strictEqual(schemaProblem(schema, { n: 1, kind: "c" }), "input.kind is not one of a, b")
    assert.strictEqual(schemaProblem(schema, { n: 1, x: 1 }), "input.x does not exist")
  })
})
