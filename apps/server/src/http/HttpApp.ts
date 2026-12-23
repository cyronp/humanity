import { GITLAB_DEFAULT_HOST, HumanityRpcs, RPC_PATH, TOKEN_PARAM } from "@humanity/contracts"
import { Effect, Fiber, Layer, Ref } from "effect"
import {
  HttpRouter,
  type HttpServerRequest,
  HttpServerResponse,
  HttpStaticServer,
} from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { join } from "node:path"
import { AuthToken } from "../AuthToken.ts"
import { answerMcp, HumanityMcp, MCP_PARSE_ERROR, MCP_PATH } from "../mcp/HumanityMcp.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { GitLabService } from "../services/GitLabService.ts"

const unauthorized = HttpServerResponse.text("Unauthorized: missing or invalid Humanity token.", {
  status: 401,
})

const queryToken = (request: HttpServerRequest.HttpServerRequest) =>
  new URL(request.url, "http://humanity.local").searchParams.get(TOKEN_PARAM)

const bearerToken = (request: HttpServerRequest.HttpServerRequest) => {
  const header = request.headers["authorization"]
  return header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined
}

const RpcRoute = HttpRouter.use(
  Effect.fn(function* (router) {
    const token = yield* AuthToken
    const upgrade = yield* RpcServer.toHttpEffectWebsocket(HumanityRpcs)
    yield* router.add("GET", RPC_PATH, (request) =>
      token.matches(queryToken(request)) ? upgrade : Effect.succeed(unauthorized),
    )
  }),
).pipe(Layer.provide(RpcSerialization.layerJson))

const AuthCheckRoute = HttpRouter.use(
  Effect.fn(function* (router) {
    const token = yield* AuthToken
    yield* router.add("GET", "/api/auth", (request) =>
      Effect.succeed(
        token.matches(bearerToken(request))
          ? HttpServerResponse.jsonUnsafe({ ok: true })
          : unauthorized,
      ),
    )
  }),
)

const McpRoute = HttpRouter.use(
  Effect.fn(function* (router) {
    const mcp = yield* HumanityMcp
    yield* router.add("POST", MCP_PATH, (request) => {
      const tools = mcp.toolsFor(request.headers["authorization"])
      if (tools === undefined) return Effect.succeed(unauthorized)
      return request.text.pipe(
        Effect.flatMap((text) =>
          Effect.try({ try: (): unknown => JSON.parse(text), catch: () => MCP_PARSE_ERROR }).pipe(
            Effect.flatMap((body) => answerMcp(tools, body)),
            Effect.catch((reply) => Effect.succeed(reply)),
          ),
        ),
        Effect.map((reply) =>
          reply.body === undefined
            ? HttpServerResponse.empty({ status: reply.status })
            : HttpServerResponse.jsonUnsafe(reply.body, { status: reply.status }),
        ),
        Effect.orElseSucceed(() => HttpServerResponse.empty({ status: 400 })),
      )
    })
    const postOnly = HttpServerResponse.empty({ status: 405, headers: { allow: "POST" } })
    yield* router.add("GET", MCP_PATH, postOnly)
    yield* router.add("DELETE", MCP_PATH, postOnly)
  }),
)

const ASSETS_CACHE = "public, max-age=31536000, immutable"
const PAGE_CACHE = "no-cache"
const HOST_LOOKUP_TIMEOUT = "250 millis"

const IMAGE_ORIGINS = [
  "https://avatars.githubusercontent.com",
  "https://secure.gravatar.com",
  "http://localhost:*",
  "http://127.0.0.1:*",
]

export const contentSecurityPolicy = (gitlabHost: string): string =>
  [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    `img-src 'self' data: blob: ${[...IMAGE_ORIGINS, `https://${gitlabHost}`].join(" ")}`,
    "media-src 'self' blob:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "frame-src http: https: blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ")

const NO_SNIFF = { "x-content-type-options": "nosniff" }

const assetHeaders = HttpRouter.middleware((response) =>
  Effect.map(response, HttpServerResponse.setHeaders(NO_SNIFF)),
).layer

const pageHeaders = (gitlabHost: Effect.Effect<string>) =>
  HttpRouter.middleware((response) =>
    Effect.gen(function* () {
      const policy = contentSecurityPolicy(yield* gitlabHost)
      return HttpServerResponse.setHeaders(yield* response, {
        ...NO_SNIFF,
        "content-security-policy": policy,
      })
    }),
  ).layer

export const staticRoutes = (
  webDist: string,
  gitlabHost: Effect.Effect<string> = Effect.succeed(GITLAB_DEFAULT_HOST),
) =>
  Layer.mergeAll(
    HttpStaticServer.layer({
      root: join(webDist, "assets"),
      prefix: "/assets",
      cacheControl: ASSETS_CACHE,
    }).pipe(Layer.provide(assetHeaders)),
    HttpStaticServer.layer({ root: webDist, spa: true, cacheControl: PAGE_CACHE }).pipe(
      Layer.provide(pageHeaders(gitlabHost)),
    ),
  )

const StaticRoute = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig
    if (config.webDist === undefined) return Layer.empty
    const gitlab = yield* GitLabService
    const known = yield* Ref.make(GITLAB_DEFAULT_HOST)
    const learn = gitlab.credentials.pipe(Effect.flatMap(({ host }) => Ref.set(known, host)))
    const scope = yield* Effect.scope
    yield* Effect.forkIn(learn, scope)
    const gitlabHost = Effect.forkIn(learn, scope).pipe(
      Effect.flatMap(Fiber.await),
      Effect.timeoutOption(HOST_LOOKUP_TIMEOUT),
      Effect.andThen(Ref.get(known)),
    )
    return staticRoutes(config.webDist, gitlabHost).pipe(Layer.orDie)
  }),
)

export const HttpApp = Layer.mergeAll(RpcRoute, AuthCheckRoute, McpRoute, StaticRoute)
