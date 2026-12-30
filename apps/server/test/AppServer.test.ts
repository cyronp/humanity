import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { fileURLToPath } from "node:url"
import { connectAppServer } from "../src/codex/AppServer.ts"
import { eventually } from "./sessionHelpers.ts"

const FIXTURE = fileURLToPath(new URL("./fixtures/codex-app-server.mjs", import.meta.url))

describe("a Codex app-server connection", () => {
  it.live("stops asking the human what Codex no longer waits for, and answers the rest", () =>
    Effect.gen(function* () {
      const seen: Array<string> = []
      const server = yield* connectAppServer({
        executable: process.execPath,
        args: [FIXTURE],
        cwd: process.cwd(),
        env: { PATH: process.env["PATH"] ?? "" },
        onRequest: ({ params }) => {
          const { id } = params as { id: number }
          seen.push(`asked ${id}`)
          return id === 1
            ? Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => seen.push("dropped 1"))))
            : Effect.succeed({ result: { decision: "accept" } })
        },
      })
      assert.strictEqual(server.cliVersion, "1.2.3")
      const until = (what: string) =>
        eventually(
          what,
          Effect.sync(() => (seen.includes(what) ? true : undefined)),
        )
      yield* server.request("ask", { id: 1 })
      yield* until("asked 1")
      yield* server.request("withdraw", { id: 1 })
      yield* until("dropped 1")

      yield* server.request("ask", { id: 2 })
      const answers = yield* eventually(
        "an answer",
        Effect.map(server.request("answers"), (given) =>
          Array.isArray(given) && given.length > 0 ? given : undefined,
        ),
      )
      assert.deepStrictEqual(answers, [{ id: 2, result: { decision: "accept" } }])
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
