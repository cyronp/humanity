import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect } from "effect"
import { HttpServerResponse } from "effect/http"
import { mcpHeldOpen } from "../src/http/HttpApp.ts"

const reply = { status: 200, body: { jsonrpc: "2.0", id: 1, result: { content: [] } } }

describe("an answer to an agent's MCP call", () => {
  it.live("is plain JSON when the tool is quick", () =>
    Effect.gen(function* () {
      const response = HttpServerResponse.toWeb(yield* mcpHeldOpen(Effect.succeed(reply)))
      assert.include(response.headers.get("content-type"), "application/json")
      assert.deepStrictEqual(yield* Effect.promise(() => response.json()), reply.body)
    }),
  )

  it.live("is a stream kept alive while the tool waits on the human", () =>
    Effect.gen(function* () {
      const answer = Effect.as(Effect.sleep("150 millis"), reply)
      const response = HttpServerResponse.toWeb(
        yield* mcpHeldOpen(answer, "10 millis", "20 millis"),
      )
      assert.include(response.headers.get("content-type"), "text/event-stream")
      const text = yield* Effect.promise(() => response.text())
      assert.isAbove(text.split(": waiting\n\n").length, 2)
      assert.isTrue(text.endsWith(`event: message\ndata: ${JSON.stringify(reply.body)}\n\n`))
    }),
  )

  it.live("stops the tool when the agent hangs up", () =>
    Effect.gen(function* () {
      const stopped = yield* Deferred.make<void>()
      const answer = Effect.never.pipe(
        Effect.onInterrupt(() => Deferred.succeed(stopped, undefined)),
      )
      const response = HttpServerResponse.toWeb(
        yield* mcpHeldOpen(answer, "10 millis", "20 millis"),
      )
      yield* Effect.promise(() => response.body?.cancel() ?? Promise.resolve())
      yield* Effect.timeout(Deferred.await(stopped), "2 seconds")
    }),
  )
})
