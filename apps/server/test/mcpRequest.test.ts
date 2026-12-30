import { assert, describe, it } from "@effect/vitest"
import { MCP_REQUEST_TOOL, QUESTION_TOOL, type Question } from "@humanity/contracts"
import { Effect } from "effect"
import type { PermissionDecision, ToolPermissionRequest } from "../src/agent/AgentRunner.ts"
import { answerMcpRequest, type McpRequest } from "../src/agent/mcpRequest.ts"

const ask = (
  request: Partial<McpRequest>,
  human: (questions: ReadonlyArray<Question>, round: number) => ReadonlyArray<string> | undefined,
) =>
  Effect.gen(function* () {
    const asked: Array<ToolPermissionRequest> = []
    const notices: Array<string> = []
    const answer = yield* answerMcpRequest(
      {
        onNotice: (text) => Effect.sync(() => void notices.push(text)),
        canUseTool: (each) =>
          Effect.sync((): PermissionDecision => {
            asked.push(each)
            const { questions = [] } = each.input as { questions?: ReadonlyArray<Question> }
            const given = human(questions, asked.length)
            if (given === undefined) return { behavior: "deny", message: "Not now." }
            const answers = Object.fromEntries(questions.map((q, at) => [q.question, given[at]]))
            return { behavior: "allow", updatedInput: { questions, answers } }
          }),
      },
      {
        id: "r1",
        server: "docs",
        mode: "form",
        message: "Where?",
        url: undefined,
        schema: undefined,
        ...request,
      },
    )
    return { answer, asked, notices }
  })

const form = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
})

describe("what an MCP server asks the human", () => {
  it.effect("is a plain yes or no when it wants no input", () =>
    Effect.gen(function* () {
      const yes = yield* ask({ schema: form({}) }, () => [])
      assert.strictEqual(yes.asked[0]?.toolName, MCP_REQUEST_TOOL)
      assert.deepStrictEqual(yes.answer, { action: "accept", content: {} })
      const no = yield* ask({ schema: form({}) }, () => undefined)
      assert.deepStrictEqual(no.answer, { action: "decline", said: "Not now." })
    }),
  )

  it.effect("goes back in the kinds the server asked for", () =>
    Effect.gen(function* () {
      const schema = form(
        {
          name: { type: "string", title: "Name" },
          size: { type: "number" },
          tags: { type: "array", items: { type: "string", enum: ["a", "b, c", "d"] } },
          place: { type: "string", oneOf: [{ const: "eu", title: "Europe" }] },
          live: { type: "boolean" },
          note: { type: "string" },
        },
        ["name", "size", "tags", "place", "live"],
      )
      const { answer, asked } = yield* ask({ schema }, () => [
        "Ada",
        "1.5",
        "a, b, c",
        "Europe",
        "Yes",
        "Leave empty",
      ])
      assert.strictEqual(asked[0]?.toolName, QUESTION_TOOL)
      assert.deepStrictEqual(answer, {
        action: "accept",
        content: { name: "Ada", size: 1.5, tags: ["a", "b, c"], place: "eu", live: true },
      })
    }),
  )

  it.effect("is asked again when an answer does not fit, keeping the others", () =>
    Effect.gen(function* () {
      const schema = form({
        name: { type: "string" },
        count: { type: "integer", minimum: 1, maximum: 9 },
      })
      const { answer, asked } = yield* ask({ schema }, (questions, round) =>
        round === 1 ? ["Ada", "many"] : questions.map(() => "3"),
      )
      const again = (asked[1]?.input as { questions: ReadonlyArray<Question> }).questions
      assert.deepStrictEqual(
        again.map(({ question }) => question),
        ["docs asks: Where? (count) It must be a whole number from 1 up to 9."],
      )
      assert.deepStrictEqual(answer, { action: "accept", content: { name: "Ada", count: 3 } })
    }),
  )

  it.effect("shows a page's address, and is accepted only once the human opened it", () =>
    Effect.gen(function* () {
      const page = { mode: "url", url: "https://example.com/login" }
      const opened = yield* ask(page, () => ["I opened it"])
      const [question] = (opened.asked[0]?.input as { questions: ReadonlyArray<Question> })
        .questions
      assert.strictEqual(question?.link, page.url)
      assert.deepStrictEqual(opened.answer, { action: "accept", content: null })
      assert.deepStrictEqual((yield* ask(page, () => ["Decline"])).answer, { action: "decline" })
      assert.deepStrictEqual((yield* ask(page, () => ["Use the other account"])).answer, {
        action: "decline",
        said: "Use the other account",
      })
    }),
  )

  it.effect("is declined aloud when it wants a secret or something Humanity cannot show", () =>
    Effect.gen(function* () {
      const refused: ReadonlyArray<Partial<McpRequest>> = [
        { schema: form({ apiKey: { type: "string" } }) },
        { schema: form({ value: { type: "string" } }), message: "Paste your access token" },
        { schema: form({ place: { type: "object" } }) },
        { mode: "url", url: "file:///etc/passwd" },
        { mode: "openai/form", schema: form({}) },
      ]
      for (const request of refused) {
        const { answer, asked, notices } = yield* ask(request, () => ["x"])
        assert.strictEqual(answer.action, "decline")
        assert.deepStrictEqual(asked, [])
        assert.strictEqual(notices.length, 1)
      }
    }),
  )
})
