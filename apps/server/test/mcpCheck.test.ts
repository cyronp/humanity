import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { writeFileSync } from "node:fs"
import { createServer, type RequestListener } from "node:http"
import { join } from "node:path"
import { checkMcpServer } from "../src/mcp/mcpCheck.ts"
import { tempDir } from "./helpers.ts"

const serve = (listener: RequestListener) =>
  Effect.acquireRelease(
    Effect.callback<{ readonly url: string; readonly close: () => void }>((resume) => {
      const server = createServer(listener)
      server.listen(0, "127.0.0.1", () => {
        const address = server.address()
        const port = typeof address === "object" && address !== null ? address.port : 0
        resume(
          Effect.succeed({
            url: `http://127.0.0.1:${port}/mcp`,
            close: () => {
              server.closeAllConnections()
              server.close()
            },
          }),
        )
      })
    }),
    ({ close }) => Effect.sync(close),
  )

const SERVER = `
const tools = [["a", "b"], ["c"]]
const reply = ({ id, method, params }) => {
  if (id === undefined) return undefined
  const page = params?.cursor === "1" ? 1 : 0
  const result =
    method === "initialize"
      ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: {} }
      : { tools: tools[page].map((name) => ({ name })), ...(page === 0 ? { nextCursor: "1" } : {}) }
  return { jsonrpc: "2.0", id, result }
}`

const answer = (message: {
  readonly id?: number
  readonly method: string
  readonly params?: { readonly cursor?: string }
}) => ({
  jsonrpc: "2.0",
  id: message.id,
  result:
    message.method === "initialize"
      ? { protocolVersion: "2025-11-25", capabilities: { tools: {} } }
      : message.params?.cursor === "next"
        ? { tools: [{ name: "c" }] }
        : { tools: [{ name: "a" }, { name: "b" }], nextCursor: "next" },
})

const http = (url: string, headers: Record<string, string> = {}) =>
  checkMcpServer({ type: "http", url, headers }, process.cwd())

const node = (...args: ReadonlyArray<string>) =>
  checkMcpServer({ type: "stdio", command: process.execPath, args, env: {} }, process.cwd())

describe("checkMcpServer", () => {
  it.live("counts the tools of a program over all their pages", () =>
    Effect.gen(function* () {
      const file = join(yield* tempDir(), "server.cjs")
      writeFileSync(
        file,
        `${SERVER}
console.log("a line that is no message")
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const message = reply(JSON.parse(line))
  if (message) console.log(JSON.stringify(message))
})`,
      )
      assert.deepStrictEqual(yield* node(file), { _tag: "Connected", tools: 3 })
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("says why a program did not start", () =>
    Effect.gen(function* () {
      const stopped = yield* node("-e", "console.error('API_KEY is missing'); process.exit(1)")
      assert.deepStrictEqual(stopped, {
        _tag: "Failed",
        reason: "It stopped: API_KEY is missing",
      })
      const absent = yield* checkMcpServer(
        { type: "stdio", command: "humanity-no-such-program", args: [], env: {} },
        process.cwd(),
      )
      assert.strictEqual(absent._tag, "Failed")
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  for (const streamed of [false, true]) {
    it.live(
      `counts the tools of a remote server that answers ${streamed ? "in a stream" : "in JSON"}`,
      () =>
        Effect.gen(function* () {
          const seen: Array<string> = []
          const { url } = yield* serve((request, response) => {
            let body = ""
            request.on("data", (part) => (body += part))
            request.on("end", () => {
              seen.push(
                `${String(request.headers.authorization)} ${String(request.headers["mcp-session-id"])}`,
              )
              const message = JSON.parse(body)
              if (message.id === undefined) return response.writeHead(202).end()
              response.setHeader("Mcp-Session-Id", "s1")
              const text = JSON.stringify(answer(message))
              if (!streamed) return response.setHeader("Content-Type", "application/json").end(text)
              // Left open, as a server with more to say does.
              response.setHeader("Content-Type", "text/event-stream")
              response.write(`: hello\n\nevent: message\ndata: ${text}\n\n`)
            })
          })
          const check = yield* http(url, { Authorization: "Bearer k" })
          assert.deepStrictEqual(check, { _tag: "Connected", tools: 3 })
          assert.deepStrictEqual(seen, [
            "Bearer k undefined",
            "Bearer k s1",
            "Bearer k s1",
            "Bearer k s1",
          ])
        }).pipe(Effect.provide(NodeServices.layer)),
    )
  }

  it.live("tells a sign-in from a failure", () =>
    Effect.gen(function* () {
      const asks = yield* serve((_, response) => response.writeHead(401).end())
      assert.deepStrictEqual(yield* http(asks.url), { _tag: "NeedsSignIn", offered: false })
      const broken = yield* serve((_, response) => response.writeHead(500).end("a stack trace"))
      assert.deepStrictEqual(yield* http(broken.url), {
        _tag: "Failed",
        reason: "It answered with HTTP 500.",
      })
      const page = yield* serve((_, response) => response.end("<html>"))
      assert.strictEqual((yield* http(page.url))._tag, "Failed")
      const gone = yield* Effect.scoped(serve(() => undefined))
      assert.deepStrictEqual(yield* http(gone.url), {
        _tag: "Failed",
        reason: "Nothing answers at its address.",
      })
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("never takes a server's key to another address", () =>
    Effect.gen(function* () {
      const reached: Array<string> = []
      const other = yield* serve((request, response) => {
        reached.push(String(request.headers.authorization))
        response.end()
      })
      const moved = yield* serve((_, response) =>
        response.writeHead(307, { Location: other.url }).end(),
      )
      assert.deepStrictEqual(yield* http(moved.url, { Authorization: "Bearer k" }), {
        _tag: "Failed",
        reason: "It moved to another address.",
      })
      assert.deepStrictEqual(reached, [])
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})
