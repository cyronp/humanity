import { NodeHttpClient } from "@effect/platform-node"
import { Effect, Layer, Stream } from "effect"
import {
  HttpClient,
  HttpClientRequest,
  HttpRouter,
  type HttpServerRequest,
  HttpServerResponse,
} from "effect/http"
import type { AgentMcpServer, RemoteMcpServer } from "../agent/AgentRunner.ts"
import { SessionEvents } from "../services/SessionEvents.ts"
import { isRecord } from "../unknown.ts"
import { HumanityMcp, MCP_PATH } from "./HumanityMcp.ts"
import { MCP_SIGN_IN_PATH, McpSignIn, type SignInOutcome } from "./McpSignIn.ts"
import { parseJson } from "./request.ts"

const GATEWAY_PATH = `${MCP_PATH}/server`
const MAX_REQUEST_BYTES = 8 * 1024 * 1024
const SIGN_IN_NEEDED = -32001

/** The address an agent gets for such a server: Humanity adds the token on the way. */
export const throughGateway = (humanity: RemoteMcpServer, name: string): AgentMcpServer => ({
  type: "http",
  url: `${humanity.url}/server/${encodeURIComponent(name)}`,
  headers: humanity.headers,
})

const isForwarded = (header: string) =>
  header === "accept" ||
  header === "content-type" ||
  header === "last-event-id" ||
  header.startsWith("mcp-")

const isReturned = (header: string) => header === "content-type" || header.startsWith("mcp-")

const pick = (
  headers: Readonly<Record<string, string | undefined>>,
  wanted: (header: string) => boolean,
) =>
  Object.fromEntries(
    Object.entries(headers).flatMap(([header, value]) =>
      value !== undefined && wanted(header) ? [[header, value]] : [],
    ),
  )

/**
 * Said as the server's answer. Left as a bare 401, an agent would try to sign in to the gateway.
 */
const answerWith = (body: Uint8Array | undefined, status: number, message: string) => {
  const call = body === undefined ? undefined : parseJson(new TextDecoder().decode(body))
  return isRecord(call) && call["id"] !== undefined
    ? HttpServerResponse.jsonUnsafe({
        jsonrpc: "2.0",
        id: call["id"],
        error: { code: SIGN_IN_NEEDED, message },
      })
    : HttpServerResponse.text(message, { status })
}

const empty = (status: number) => HttpServerResponse.empty({ status })

const readBody = (request: HttpServerRequest.HttpServerRequest) =>
  request.stream.pipe(
    Stream.runFoldEffect(
      () => ({ parts: [] as Array<Uint8Array>, size: 0 }),
      ({ parts, size }, part) =>
        size + part.byteLength > MAX_REQUEST_BYTES
          ? Effect.fail("too large" as const)
          : Effect.succeed({ parts: [...parts, part], size: size + part.byteLength }),
    ),
    Effect.map(({ parts }) => new Uint8Array(Buffer.concat(parts))),
  )

const GatewayRoute = HttpRouter.use(
  Effect.fn(function* (router) {
    const mcp = yield* HumanityMcp
    const signIn = yield* McpSignIn
    // It follows no redirect, which would take the token to an address nobody set up.
    const client = HttpClient.withScope(yield* HttpClient.HttpClient)

    const handle = Effect.fn(function* (
      method: "POST" | "GET" | "DELETE",
      request: HttpServerRequest.HttpServerRequest,
    ) {
      // Only an agent calls this. A web page sends its origin.
      if (request.headers["origin"] !== undefined) return empty(403)
      const { name = "" } = yield* HttpRouter.params
      const tools = mcp.toolsFor(request.headers["authorization"])
      if (tools === undefined) return empty(401)
      const upstream = tools.upstreams?.get(name)
      if (upstream === undefined) return empty(404)
      const body = method === "POST" ? yield* readBody(request) : undefined

      const send = (token: string) => {
        const outgoing = HttpClientRequest.make(method)(upstream.url).pipe(
          HttpClientRequest.setHeaders({
            ...upstream.headers,
            ...pick(request.headers, isForwarded),
          }),
          HttpClientRequest.bearerToken(token),
        )
        return client.execute(
          body === undefined
            ? outgoing
            : HttpClientRequest.bodyUint8Array(
                outgoing,
                body,
                request.headers["content-type"] ?? "application/json",
              ),
        )
      }

      const signInAgain = answerWith(
        body,
        401,
        `Humanity is no longer signed in to ${name}. Ask the human to sign in under Settings, MCP.`,
      )
      const token = yield* signIn.accessToken(upstream)
      if (token === undefined) return signInAgain
      let response = yield* send(token)
      if (response.status === 401) {
        const next = yield* signIn.accessToken(upstream, token)
        if (next === undefined) return signInAgain
        response = yield* send(next)
        if (response.status === 401) return signInAgain
      }
      if (response.status >= 300 && response.status < 400) {
        return answerWith(body, 502, `${name} moved to another address.`)
      }
      const headers = pick(response.headers, isReturned)
      return HttpServerResponse.stream(response.stream, {
        status: response.status,
        headers: { ...headers, "cache-control": "no-store, no-transform" },
        ...(headers["content-type"] === undefined ? {} : { contentType: headers["content-type"] }),
      })
    })

    for (const method of ["POST", "GET", "DELETE"] as const) {
      yield* router.add(method, `${GATEWAY_PATH}/:name`, (request) =>
        handle(method, request).pipe(
          Effect.catch((error) =>
            error === "too large"
              ? Effect.succeed(empty(413))
              : Effect.as(
                  Effect.logWarning("An MCP server could not be reached", error._tag),
                  HttpServerResponse.text("The MCP server could not be reached.", { status: 502 }),
                ),
          ),
        ),
      )
    }
  }),
).pipe(Layer.provide(NodeHttpClient.layerNodeHttp))

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`)

const page = (outcome: SignInOutcome) => {
  const [title, detail] =
    outcome._tag === "SignedIn"
      ? [`Signed in to ${outcome.name}`, "You can close this page and go back to Humanity."]
      : [
          outcome.name === undefined ? "Not signed in" : `Not signed in to ${outcome.name}`,
          outcome.reason,
        ]
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
<style>
body { font: 16px/1.5 system-ui, sans-serif; display: grid; place-content: center; min-height: 90vh; text-align: center; padding: 1rem }
h1 { font-size: 1.25rem; margin: 0 0 .25rem }
p { margin: 0; opacity: .7 }
</style>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(detail)}</p>
</html>`
}

/** Where a server's sign-in page sends the browser back to. Its `state` is what lets it in. */
const SignedInRoute = HttpRouter.use(
  Effect.fn(function* (router) {
    const signIn = yield* McpSignIn
    const events = yield* SessionEvents
    yield* router.add("GET", MCP_SIGN_IN_PATH, (request) =>
      Effect.gen(function* () {
        const answer = new URL(request.url, "http://humanity.local").searchParams
        const outcome = yield* signIn.finish(answer)
        if (outcome._tag === "SignedIn") {
          yield* events.publishApp({ _tag: "Changed", part: "extensions" })
        }
        return HttpServerResponse.html(page(outcome)).pipe(
          HttpServerResponse.setHeaders({
            "cache-control": "no-store",
            "referrer-policy": "no-referrer",
            "x-content-type-options": "nosniff",
            "content-security-policy":
              "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
          }),
        )
      }),
    )
  }),
)

export const McpGatewayRoutes = Layer.mergeAll(GatewayRoute, SignedInRoute)
