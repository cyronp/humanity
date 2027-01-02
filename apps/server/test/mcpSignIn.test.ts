import { NodeHttpServer } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HttpBody, HttpClient, HttpRouter } from "effect/http"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { McpGatewayRoutes, throughGateway } from "../src/mcp/gateway.ts"
import { HumanityMcp } from "../src/mcp/HumanityMcp.ts"
import { ExtensionsService } from "../src/services/ExtensionsService.ts"
import { SessionEvents } from "../src/services/SessionEvents.ts"
import { fakeSignInServer, type FakeSignInOptions } from "./fakeSignInServer.ts"
import { baseLayer, tempDir } from "./helpers.ts"

const app = (home: string) =>
  HttpRouter.serve(McpGatewayRoutes, { disableLogger: true }).pipe(
    Layer.provideMerge(ExtensionsService.layer),
    Layer.provideMerge(SessionEvents.layer),
    Layer.provideMerge(HumanityMcp.layer),
    Layer.provideMerge(NodeHttpServer.layerTest),
    Layer.provideMerge(baseLayer(home)),
  )

const filesIn = (home: string) => {
  const dir = join(home, "mcp-sign-ins")
  return existsSync(dir) ? readdirSync(dir).map((name) => join(dir, name)) : []
}

/** A server named `tracker` in Settings. */
const setUp = (options?: FakeSignInOptions) =>
  Effect.gen(function* () {
    const extensions = yield* ExtensionsService
    const server = yield* fakeSignInServer(options)
    yield* extensions.saveMcpServer(null, "tracker", {
      _tag: "http",
      url: server.url,
      headers: [{ name: "X-Team", value: "core" }],
    })
    return { extensions, server }
  })

const signedIn = (options?: FakeSignInOptions) =>
  Effect.gen(function* () {
    const { extensions, server } = yield* setUp(options)
    const http = yield* HttpClient.HttpClient
    const back = server.approve(yield* extensions.signInMcpServer("tracker"))
    const page = yield* (yield* http.get(back)).text
    assert.include(page, "Signed in to tracker")
    server.seen.length = 0
    return { extensions, server, back }
  })

/** What an agent in a thread does with the server it was given. */
const agent = Effect.gen(function* () {
  const extensions = yield* ExtensionsService
  const mcp = yield* HumanityMcp
  const http = yield* HttpClient.HttpClient
  const { upstreams } = yield* extensions.forAgent()
  const humanity = yield* mcp.serve({
    upstreams: new Map(upstreams.map((each) => [each.name, each])),
  })
  const given = throughGateway(humanity, "tracker")
  const url = given.type === "stdio" ? "" : new URL(given.url).pathname
  const headers = given.type === "stdio" ? {} : given.headers
  const call = (extra: Record<string, string> = {}) =>
    http.post(url, {
      headers: { ...headers, accept: "application/json, text/event-stream", ...extra },
      body: HttpBody.text(
        JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" }),
        "application/json",
      ),
    })
  return { call, given }
})

describe("signing in to an MCP server", () => {
  it.live("signs in, keeps the token out of the agent's reach and out of Settings", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const { extensions, server } = yield* setUp()
        assert.deepStrictEqual(yield* extensions.checkMcpServer("tracker"), {
          _tag: "NeedsSignIn",
          offered: true,
        })
        const http = yield* HttpClient.HttpClient
        const address = new URL(yield* extensions.signInMcpServer("tracker"))
        assert.strictEqual(address.searchParams.get("resource"), server.url)
        assert.strictEqual(address.searchParams.get("scope"), "read")
        const back = server.approve(address.href)
        assert.include(yield* (yield* http.get(back)).text, "Signed in to tracker")
        assert.include(yield* (yield* http.get(back)).text, "no longer open")

        assert.deepStrictEqual(yield* extensions.checkMcpServer("tracker"), {
          _tag: "Connected",
          tools: 1,
        })
        const listed = yield* extensions.list(undefined)
        assert.isTrue(listed.mcpServers[0]?.signedIn)
        assert.notInclude(JSON.stringify(listed), "access-1")
        const [file = ""] = filesIn(home)
        assert.include(readFileSync(file, "utf8"), "refresh-1")
        if (process.platform !== "win32") {
          assert.strictEqual(statSync(file).mode & 0o777, 0o600)
          assert.strictEqual(statSync(join(home, "mcp-sign-ins")).mode & 0o777, 0o700)
        }

        const { call, given } = yield* agent
        assert.notInclude(JSON.stringify(given), "access-1")
        assert.notInclude(JSON.stringify(given), server.origin)
        const reply = yield* call({ "mcp-session-id": "s1" })
        assert.strictEqual(reply.status, 200)
        assert.strictEqual(reply.headers["mcp-session-id"], "s1")
        assert.deepInclude(yield* reply.json, { id: 7, result: { tools: [{ name: "issues" }] } })
        assert.strictEqual(server.sessions.at(-1), "s1")
        assert.strictEqual(server.seen.at(-1), "Bearer access-1")
      }).pipe(Effect.provide(app(home)))
    }),
  )

  it.live("renews an ended token once for calls made together, and asks again once it can't", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const { extensions, server } = yield* signedIn()
        const { call } = yield* agent
        server.expire()
        const replies = yield* Effect.all([call(), call(), call()], { concurrency: "unbounded" })
        assert.deepStrictEqual(
          replies.map(({ status }) => status),
          [200, 200, 200],
        )
        assert.deepStrictEqual(server.grants, ["authorization_code", "refresh_token"])
        assert.include(readFileSync(filesIn(home)[0] ?? "", "utf8"), "refresh-2")

        server.revoke()
        const refused = yield* call()
        assert.strictEqual(refused.status, 200)
        assert.include(yield* refused.text, "Ask the human to sign in")
        assert.deepStrictEqual(filesIn(home), [])
        assert.deepStrictEqual(yield* extensions.checkMcpServer("tracker"), {
          _tag: "NeedsSignIn",
          offered: true,
        })
      }).pipe(Effect.provide(app(home)))
    }),
  )

  it.live("serves the gateway only to the agent of a running thread", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const { server } = yield* signedIn()
        const { call } = yield* agent
        assert.strictEqual((yield* call({ Authorization: "Bearer nope" })).status, 401)
        assert.strictEqual((yield* call({ Origin: "https://evil.dev" })).status, 403)
        const other = yield* (yield* HumanityMcp).serve({})
        const http = yield* HttpClient.HttpClient
        const notGiven = yield* http.post("/mcp/server/tracker", { headers: other.headers })
        assert.strictEqual(notGiven.status, 404)
        assert.deepStrictEqual(server.seen, [])
      }).pipe(Effect.provide(app(home)))
    }),
  )

  it.live("never takes the token to another address", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const elsewhere = yield* fakeSignInServer()
        const { extensions } = yield* signedIn({ redirect: elsewhere.url })
        const { call } = yield* agent
        assert.include(yield* (yield* call()).text, "moved to another address")
        assert.deepStrictEqual(elsewhere.seen, [])

        yield* extensions.saveMcpServer("tracker", "tracker", {
          _tag: "http",
          url: elsewhere.url,
          headers: [],
        })
        assert.deepStrictEqual((yield* extensions.forAgent()).upstreams, [])
        assert.deepStrictEqual(filesIn(home), [])
      }).pipe(Effect.provide(app(home)))
    }),
  )

  it.live("keeps the sign-in when a server is renamed, and forgets it with the server", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const { extensions, server } = yield* signedIn()
        const transport = {
          _tag: "http",
          url: server.url,
          headers: [{ name: "X-Team", value: null }],
        } as const
        yield* extensions.saveMcpServer("tracker", "issues", transport)
        assert.strictEqual((yield* extensions.checkMcpServer("issues"))._tag, "Connected")
        yield* extensions.signOutMcpServer("issues")
        assert.strictEqual((yield* extensions.checkMcpServer("issues"))._tag, "NeedsSignIn")

        const http = yield* HttpClient.HttpClient
        yield* http.get(server.approve(yield* extensions.signInMcpServer("issues")))
        assert.lengthOf(filesIn(home), 1)
        yield* extensions.removeMcpServer("issues")
        assert.deepStrictEqual(filesIn(home), [])
      }).pipe(Effect.provide(app(home)))
    }),
  )

  it.live("refuses a sign-in it can't trust or can't make", () =>
    Effect.gen(function* () {
      const reason = (options: FakeSignInOptions) =>
        Effect.gen(function* () {
          const { extensions } = yield* setUp(options)
          const error = yield* extensions.signInMcpServer("tracker").pipe(Effect.flip)
          return error.message
        }).pipe(Effect.provide(Layer.unwrap(Effect.map(tempDir(), app))))
      assert.include(yield* reason({ register: false }), "Add a key from its site")
      assert.include(yield* reason({ issuer: "https://other.dev" }), "offers no sign-in")
      assert.include(yield* reason({ resource: "https://other.dev/mcp" }), "offers no sign-in")
    }),
  )

  it.live("answers a page that was sent back with an error, or with no sign-in open", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const { extensions } = yield* setUp()
        const http = yield* HttpClient.HttpClient
        const state = new URL(yield* extensions.signInMcpServer("tracker")).searchParams.get(
          "state",
        )
        const denied = yield* http.get(`/mcp/signed-in?error=access_denied&state=${state}`)
        assert.include(yield* denied.text, "You did not allow it")
        const unknown = yield* http.get("/mcp/signed-in?code=x&state=%3Cscript%3E")
        const text = yield* unknown.text
        assert.include(text, "no longer open")
        assert.notInclude(text, "<script")
        assert.deepStrictEqual(filesIn(home), [])
      }).pipe(Effect.provide(app(home)))
    }),
  )
})
