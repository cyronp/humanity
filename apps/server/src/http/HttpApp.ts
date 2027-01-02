import {
  GITLAB_DEFAULT_HOST,
  HumanityRpcs,
  RPC_PATH,
  SPEECH_PATH,
  SPEECH_TRANSCRIBE_PATH,
  TOKEN_PARAM,
} from "@humanity/contracts"
import { type Duration, Effect, Fiber, Layer, Option, Ref, Stream } from "effect"
import {
  HttpBody,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
  HttpStaticServer,
} from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { join } from "node:path"
import { Readable } from "node:stream"
import { promisify } from "node:util"
import { gzip } from "node:zlib"
import { AuthToken } from "../AuthToken.ts"
import {
  answerMcp,
  HumanityMcp,
  type HumanityTools,
  MCP_PARSE_ERROR,
  MCP_PATH,
  type McpReply,
} from "../mcp/HumanityMcp.ts"
import { McpGatewayRoutes } from "../mcp/gateway.ts"
import { OUTSIDE_PATH, OutsideApps } from "../mcp/OutsideApps.ts"
import { makeOutsideTools } from "../mcp/outsideTools.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { GitLabService } from "../services/GitLabService.ts"
import { ProjectService } from "../services/ProjectService.ts"
import { SessionService } from "../services/SessionService.ts"
import { SpeechService } from "../speech/SpeechService.ts"

const gzipAsync = promisify(gzip)
const COMPRESSIBLE_MIME = /^(?:text\/|application\/(?:javascript|json|xml|wasm)|image\/svg\+xml)/i
const MIN_COMPRESS_BYTES = 1024
const MAX_GZIP_CACHE_BYTES = 16 * 1024 * 1024
const HOST_CACHE_TTL_MS = 30_000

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

const MAX_TRANSCRIBE_BYTES = 16_000 * 4 * 600 // 10 minutes of 16kHz float32 PCM

const SpeechRoute = HttpRouter.use(
  Effect.fn(function* (router) {
    const token = yield* AuthToken
    const speech = yield* SpeechService
    yield* router.add("GET", `${SPEECH_PATH}/:name`, (request) =>
      Effect.gen(function* () {
        if (!token.matches(bearerToken(request))) return unauthorized
        const { name = "" } = yield* HttpRouter.params
        const path = yield* speech.file(name)
        if (path === undefined) return HttpServerResponse.empty({ status: 404 })
        return yield* HttpServerResponse.file(path, {
          contentType: "application/octet-stream",
          headers: { "cache-control": "no-store" },
        }).pipe(Effect.orElseSucceed(() => HttpServerResponse.empty({ status: 404 })))
      }),
    )
    yield* router.add("POST", SPEECH_TRANSCRIBE_PATH, (request) =>
      Effect.gen(function* () {
        if (!token.matches(bearerToken(request))) return unauthorized
        const parsed = new URL(request.url, "http://humanity.local")
        const modelId = parsed.searchParams.get("model") ?? ""
        const language = parsed.searchParams.get("language") ?? "en"
        if (modelId === "") {
          return HttpServerResponse.jsonUnsafe({ error: "Missing voice model." }, { status: 400 })
        }
        const raw = yield* request.arrayBuffer.pipe(
          Effect.map((buf) => new Uint8Array(buf)),
          Effect.orElseSucceed(() => new Uint8Array(0)),
        )
        if (
          raw.byteLength === 0 ||
          raw.byteLength > MAX_TRANSCRIBE_BYTES ||
          raw.byteLength % 4 !== 0
        ) {
          return HttpServerResponse.jsonUnsafe(
            { error: "Invalid audio recording payload." },
            { status: 400 },
          )
        }
        const aligned = raw.byteOffset % 4 === 0 ? raw : Uint8Array.from(raw)
        const pcm = new Float32Array(aligned.buffer, aligned.byteOffset, aligned.byteLength / 4)
        return yield* speech.transcribe({ modelId, language, pcm }).pipe(
          Effect.map((text) => HttpServerResponse.jsonUnsafe({ text })),
          Effect.catch((error) =>
            Effect.succeed(HttpServerResponse.jsonUnsafe({ error: error.reason }, { status: 422 })),
          ),
        )
      }),
    )
  }),
)

const EVENT_STREAM = "text/event-stream"
const MCP_JSON_WITHIN = "10 seconds"
const MCP_KEEP_ALIVE = "15 seconds"

const mcpJson = (reply: McpReply) =>
  reply.body === undefined
    ? HttpServerResponse.empty({ status: reply.status })
    : HttpServerResponse.jsonUnsafe(reply.body, { status: reply.status })

// A tool can wait for hours on the human. HTTP clients give up on a request that stays silent
// for minutes, so an answer that takes longer goes out as a stream that is kept alive.
export const mcpHeldOpen = (
  answer: Effect.Effect<McpReply>,
  jsonWithin: Duration.Input = MCP_JSON_WITHIN,
  keepAlive: Duration.Input = MCP_KEEP_ALIVE,
): Effect.Effect<HttpServerResponse.HttpServerResponse> =>
  Effect.gen(function* () {
    const answering = yield* Effect.forkDetach(answer)
    const stop = Fiber.interrupt(answering)
    const early = yield* Fiber.join(answering).pipe(
      Effect.timeoutOption(jsonWithin),
      Effect.onInterrupt(() => stop),
    )
    if (Option.isSome(early)) return mcpJson(early.value)
    const said = Stream.fromEffect(Fiber.join(answering)).pipe(
      Stream.map((reply) => `event: message\ndata: ${JSON.stringify(reply.body)}\n\n`),
    )
    const waiting = Stream.tick(keepAlive).pipe(Stream.map(() => ": waiting\n\n"))
    return HttpServerResponse.stream(
      Stream.merge(said, waiting, { haltStrategy: "left" }).pipe(
        Stream.ensuring(stop),
        Stream.encodeText,
      ),
      { contentType: EVENT_STREAM, headers: { "cache-control": "no-cache" } },
    )
  })

const answerPost = (
  request: HttpServerRequest.HttpServerRequest,
  tools: HumanityTools | undefined,
) => {
  if (tools === undefined) return Effect.succeed(unauthorized)
  return request.text.pipe(
    Effect.flatMap((text) => {
      const answer = Effect.try({
        try: (): unknown => JSON.parse(text),
        catch: () => MCP_PARSE_ERROR,
      }).pipe(
        Effect.flatMap((body) => answerMcp(tools, body)),
        Effect.catch((reply) => Effect.succeed(reply)),
      )
      return request.headers["accept"]?.includes(EVENT_STREAM) === true
        ? mcpHeldOpen(answer)
        : Effect.map(answer, mcpJson)
    }),
    Effect.orElseSucceed(() => HttpServerResponse.empty({ status: 400 })),
  )
}

const McpRoute = HttpRouter.use(
  Effect.fn(function* (router) {
    const mcp = yield* HumanityMcp
    const apps = yield* OutsideApps
    const projects = yield* ProjectService
    const sessions = yield* SessionService
    yield* router.add("POST", MCP_PATH, (request) =>
      answerPost(request, mcp.toolsFor(request.headers["authorization"])),
    )
    yield* router.add("POST", OUTSIDE_PATH, (request) =>
      Effect.flatMap(apps.appFor(request.headers["authorization"]), (app) =>
        answerPost(
          request,
          app === undefined
            ? undefined
            : {
                outside: makeOutsideTools({
                  app,
                  apps,
                  projects: projects.list,
                  threads: sessions.outside,
                }),
              },
        ),
      ),
    )
    const postOnly = HttpServerResponse.empty({ status: 405, headers: { allow: "POST" } })
    for (const path of [MCP_PATH, OUTSIDE_PATH] as const) {
      yield* router.add("GET", path, postOnly)
      yield* router.add("DELETE", path, postOnly)
    }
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

const readBodyBytes = (body: HttpBody.HttpBody): Effect.Effect<Uint8Array | undefined> => {
  if (body._tag === "Uint8Array") return Effect.succeed(body.body)
  if (body._tag === "Raw" && body.body instanceof Readable) {
    const readable = body.body
    return Effect.tryPromise(async () => {
      const chunks: Array<Buffer> = []
      for await (const chunk of readable) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array))
      }
      const buf = Buffer.concat(chunks)
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    }).pipe(Effect.orElseSucceed(() => undefined))
  }
  if (body._tag !== "Stream") return Effect.succeed(undefined)
  return Stream.runCollect(body.stream).pipe(
    Effect.map((chunks) => {
      let total = 0
      for (const chunk of chunks) total += chunk.byteLength
      const out = new Uint8Array(total)
      let offset = 0
      for (const chunk of chunks) {
        out.set(chunk, offset)
        offset += chunk.byteLength
      }
      return out
    }),
    Effect.orElseSucceed(() => undefined),
  )
}

const makeAssetHeaders = () => {
  const cache = new Map<string, Uint8Array>()
  let cachedBytes = 0

  const remember = (key: string, data: Uint8Array) => {
    if (data.byteLength > MAX_GZIP_CACHE_BYTES) return
    const existing = cache.get(key)
    if (existing !== undefined) {
      cachedBytes -= existing.byteLength
      cache.delete(key)
    }
    while (cachedBytes + data.byteLength > MAX_GZIP_CACHE_BYTES && cache.size > 0) {
      const oldest = cache.entries().next().value
      if (oldest === undefined) break
      cache.delete(oldest[0])
      cachedBytes -= oldest[1].byteLength
    }
    cache.set(key, data)
    cachedBytes += data.byteLength
  }

  return HttpRouter.middleware((effect) =>
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest
      const response = HttpServerResponse.setHeaders(yield* effect, NO_SNIFF)
      if (
        request.method !== "GET" ||
        response.status !== 200 ||
        request.headers["range"] !== undefined ||
        response.headers["content-encoding"] !== undefined
      ) {
        return response
      }
      const accept = request.headers["accept-encoding"] ?? ""
      if (!/\bgzip\b/i.test(accept)) return response
      const body = response.body
      if (body._tag !== "Stream" && body._tag !== "Uint8Array" && body._tag !== "Raw") {
        return response
      }
      const contentType = response.headers["content-type"] ?? body.contentType ?? ""
      if (!COMPRESSIBLE_MIME.test(contentType)) return response
      const headerLen = response.headers["content-length"]
      const rawLength =
        body.contentLength ?? (headerLen === undefined ? undefined : Number(headerLen))
      if (rawLength !== undefined && rawLength < MIN_COMPRESS_BYTES) return response

      const cached = cache.get(request.url)
      if (cached !== undefined) {
        return HttpServerResponse.setBody(
          HttpServerResponse.removeHeader(
            HttpServerResponse.setHeaders(response, {
              "content-encoding": "gzip",
              vary: "Accept-Encoding",
            }),
            "content-length",
          ),
          HttpBody.uint8Array(cached, contentType),
        )
      }

      const raw = yield* readBodyBytes(body)
      if (raw === undefined || raw.byteLength < MIN_COMPRESS_BYTES) {
        return raw === undefined
          ? response
          : HttpServerResponse.setBody(
              HttpServerResponse.removeHeader(response, "content-length"),
              HttpBody.uint8Array(raw, contentType),
            )
      }

      const compressed = yield* Effect.tryPromise(() => gzipAsync(raw, { level: 6 })).pipe(
        Effect.map((buf) => new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)),
        Effect.orElseSucceed(() => undefined),
      )
      if (compressed === undefined || compressed.byteLength >= raw.byteLength) {
        return HttpServerResponse.setBody(
          HttpServerResponse.removeHeader(response, "content-length"),
          HttpBody.uint8Array(raw, contentType),
        )
      }

      remember(request.url, compressed)
      return HttpServerResponse.setBody(
        HttpServerResponse.removeHeader(
          HttpServerResponse.setHeaders(response, {
            "content-encoding": "gzip",
            vary: "Accept-Encoding",
          }),
          "content-length",
        ),
        HttpBody.uint8Array(compressed, contentType),
      )
    }),
  ).layer
}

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
    }).pipe(Layer.provide(makeAssetHeaders())),
    HttpStaticServer.layer({ root: webDist, spa: true, cacheControl: PAGE_CACHE }).pipe(
      Layer.provide(pageHeaders(gitlabHost)),
    ),
  )

const StaticRoute = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig
    if (config.webDist === undefined) return Layer.empty
    const gitlab = yield* GitLabService
    const known = yield* Ref.make({ host: GITLAB_DEFAULT_HOST, checkedAt: 0 })
    const learn = gitlab.credentials.pipe(
      Effect.flatMap(({ host }) => Ref.set(known, { host, checkedAt: Date.now() })),
    )
    const scope = yield* Effect.scope
    yield* Effect.forkIn(learn, scope)
    const gitlabHost = Effect.gen(function* () {
      const current = yield* Ref.get(known)
      if (Date.now() - current.checkedAt >= HOST_CACHE_TTL_MS) {
        yield* Effect.forkIn(learn, scope).pipe(
          Effect.flatMap(Fiber.await),
          Effect.timeoutOption(HOST_LOOKUP_TIMEOUT),
        )
      }
      return (yield* Ref.get(known)).host
    })
    return staticRoutes(config.webDist, gitlabHost).pipe(Layer.orDie)
  }),
)

export const HttpApp = Layer.mergeAll(
  RpcRoute,
  AuthCheckRoute,
  SpeechRoute,
  McpRoute,
  McpGatewayRoutes,
  StaticRoute,
)
