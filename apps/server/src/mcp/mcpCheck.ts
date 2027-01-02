import type { McpServerCheck } from "@humanity/contracts"
import { Data, Deferred, Effect, Queue, type Scope, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { extname } from "node:path"
import type { AgentMcpServer } from "../agent/AgentRunner.ts"
import { findCommand, systemLocateOptions } from "../agent/installedCli.ts"
import { isRecord } from "../unknown.ts"
import { APP_VERSION } from "../version.ts"
import { parseJson, readText, requestSameOrigin } from "./request.ts"

const PROTOCOL = "2025-11-25"
/** A first `npx` downloads the server before it answers. */
const LOCAL_WAIT = "60 seconds"
const REMOTE_WAIT = "15 seconds"
const MAX_PAGES = 20

class CheckFailed extends Data.TaggedError("CheckFailed")<{
  readonly reason: string
  readonly signIn?: boolean
}> {}

const failed = (reason: string) => new CheckFailed({ reason })

interface Peer {
  readonly request: (method: string, params: unknown) => Effect.Effect<unknown, CheckFailed>
  readonly notify: (method: string) => Effect.Effect<void, CheckFailed>
}

const INITIALIZE = {
  protocolVersion: PROTOCOL,
  capabilities: {},
  clientInfo: { name: "humanity", title: "Humanity", version: APP_VERSION },
}

const resultOf = (message: unknown): Effect.Effect<unknown, CheckFailed> => {
  if (!isRecord(message)) return Effect.fail(failed("It did not answer as an MCP server does."))
  const error = message["error"]
  if (error === undefined || error === null) return Effect.succeed(message["result"])
  return Effect.fail(
    failed(
      isRecord(error) && typeof error["message"] === "string"
        ? oneLine(error["message"])
        : "It answered with an error.",
    ),
  )
}

const oneLine = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim()
  return line.length > 200 ? `${line.slice(0, 199)}…` : line
}

const countTools = (peer: Peer): Effect.Effect<McpServerCheck, CheckFailed> =>
  Effect.gen(function* () {
    const hello = yield* peer.request("initialize", INITIALIZE)
    if (!isRecord(hello) || typeof hello["protocolVersion"] !== "string") {
      return yield* failed("It did not answer as an MCP server does.")
    }
    yield* peer.notify("notifications/initialized")
    if (!isRecord(hello["capabilities"]) || hello["capabilities"]["tools"] === undefined) {
      return { _tag: "Connected", tools: 0 }
    }
    let tools = 0
    let cursor: string | undefined
    for (let page = 0; page < MAX_PAGES; page++) {
      const reply = yield* peer.request("tools/list", cursor === undefined ? {} : { cursor })
      if (!isRecord(reply) || !Array.isArray(reply["tools"])) break
      tools += reply["tools"].length
      cursor = typeof reply["nextCursor"] === "string" ? reply["nextCursor"] : undefined
      if (cursor === undefined) break
    }
    return { _tag: "Connected", tools }
  })

const eventsIn = (text: string): ReadonlyArray<unknown> =>
  text
    .split(/\r?\n\r?\n/)
    .slice(0, -1)
    .map((event) =>
      parseJson(
        event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n"),
      ),
    )

const answerTo = (text: string, id: number) =>
  eventsIn(text).find((message) => isRecord(message) && message["id"] === id)

const unreachable = (cause: unknown) => {
  const reason = cause instanceof Error ? cause.cause : undefined
  const code = isRecord(reason) ? reason["code"] : undefined
  return failed(
    code === "ENOTFOUND" || code === "EAI_AGAIN"
      ? "Its address was not found."
      : code === "ECONNREFUSED"
        ? "Nothing answers at its address."
        : "It could not be reached.",
  )
}

const refusal = (response: Response) =>
  response.status === 401
    ? new CheckFailed({ reason: "It asks you to sign in.", signIn: true })
    : failed(
        response.status === 403
          ? "It refused the key it was given (403)."
          : response.status >= 300 && response.status <= 399
            ? "It moved to another address."
            : `It answered with HTTP ${response.status}.`,
      )

const httpPeer = (url: string, headers: Readonly<Record<string, string>>): Peer => {
  let nextId = 1
  let session: string | undefined
  const post = (message: Record<string, unknown>, id: number | undefined) =>
    Effect.tryPromise({
      try: async (signal) => {
        const response = await requestSameOrigin(url, {
          method: "POST",
          signal,
          headers: {
            ...headers,
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            ...(session === undefined
              ? {}
              : { "Mcp-Session-Id": session, "MCP-Protocol-Version": PROTOCOL }),
          },
          body: JSON.stringify({ jsonrpc: "2.0", ...message }),
        })
        session ??= response.headers.get("mcp-session-id") ?? undefined
        if (!response.ok) {
          await response.body?.cancel()
          throw refusal(response)
        }
        if (id === undefined) {
          await response.body?.cancel()
          return undefined
        }
        return (response.headers.get("content-type") ?? "").includes("text/event-stream")
          ? answerTo(await readText(response, (text) => answerTo(text, id) !== undefined), id)
          : parseJson(await readText(response))
      },
      catch: (cause) => (cause instanceof CheckFailed ? cause : unreachable(cause)),
    })
  return {
    request: (method, params) =>
      Effect.suspend(() => {
        const id = nextId++
        return Effect.flatMap(post({ id, method, params }, id), resultOf)
      }),
    notify: (method) => Effect.asVoid(post({ method }, undefined)),
  }
}

const checkEvents = (url: string, headers: Readonly<Record<string, string>>) =>
  Effect.tryPromise({
    try: async (signal): Promise<McpServerCheck> => {
      const response = await requestSameOrigin(url, {
        signal,
        headers: { ...headers, Accept: "text/event-stream" },
      })
      await response.body?.cancel()
      if (!response.ok) throw refusal(response)
      if (!(response.headers.get("content-type") ?? "").includes("text/event-stream")) {
        throw failed("It did not answer as an MCP server does.")
      }
      return { _tag: "Connected", tools: null }
    },
    catch: (cause) => (cause instanceof CheckFailed ? cause : unreachable(cause)),
  })

/** `npx` is a batch file on Windows, which only its shell runs. */
const batchCommand = (command: string, args: ReadonlyArray<string>) => {
  if (process.platform !== "win32") return undefined
  const found = extname(command) === "" ? findCommand(command, systemLocateOptions()) : command
  if (found === undefined || !/\.(?:cmd|bat)$/i.test(found)) return undefined
  return [found, ...args].map((part) => `"${part}"`).join(" ")
}

const stdioPeer = (
  server: Extract<AgentMcpServer, { readonly type: "stdio" }>,
  cwd: string,
): Effect.Effect<Peer, CheckFailed, Scope.Scope | ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const scope = yield* Effect.scope
    const outbound = yield* Queue.unbounded<string>()
    const waiting = new Map<number, Deferred.Deferred<unknown>>()
    const gone = yield* Deferred.make<never, CheckFailed>()
    let lastWords = ""
    const batch = batchCommand(server.command, server.args)
    if (batch !== undefined && [server.command, ...server.args].some((part) => /["%]/.test(part))) {
      return yield* failed('Its command holds " or %, so it can only be checked in a thread.')
    }
    const handle = yield* spawner
      .spawn(
        ChildProcess.make(batch ?? server.command, batch === undefined ? [...server.args] : [], {
          cwd,
          extendEnv: true,
          env: { ...server.env },
          ...(batch === undefined ? {} : { shell: true }),
          stdin: Stream.fromQueue(outbound).pipe(
            Stream.map((line) => `${line}\n`),
            Stream.encodeText,
          ),
        }),
      )
      .pipe(Effect.mapError(() => failed(`The command ${server.command} could not be started.`)))
    yield* handle.stderr.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        Effect.sync(() => {
          if (line.trim() !== "") lastWords = line
        }),
      ),
      Effect.ignore,
      Effect.forkIn(scope),
    )
    yield* handle.stdout.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) => {
        const message = parseJson(line)
        const id = isRecord(message) && message["method"] === undefined ? message["id"] : undefined
        const waiter = typeof id === "number" ? waiting.get(id) : undefined
        return waiter === undefined ? Effect.void : Deferred.succeed(waiter, message)
      }),
      Effect.ignore,
      // What it said last can arrive after its output closed.
      Effect.andThen(Effect.sleep("100 millis")),
      Effect.andThen(
        Effect.suspend(() =>
          Deferred.fail(
            gone,
            failed(lastWords === "" ? "It stopped at once." : `It stopped: ${oneLine(lastWords)}`),
          ),
        ),
      ),
      Effect.forkIn(scope),
    )
    const send = (message: Record<string, unknown>) =>
      Queue.offer(outbound, JSON.stringify({ jsonrpc: "2.0", ...message })).pipe(Effect.asVoid)
    let nextId = 1
    return {
      request: (method, params) =>
        Effect.gen(function* () {
          const id = nextId++
          const waiter = yield* Deferred.make<unknown>()
          waiting.set(id, waiter)
          yield* send({ id, method, params })
          return yield* Effect.flatMap(
            Effect.raceFirst(Deferred.await(waiter), Deferred.await(gone)),
            resultOf,
          )
        }),
      notify: (method) => send({ method }),
    }
  })

/** Starts or reaches a server the way an agent would, and counts its tools. */
export const checkMcpServer = (
  server: AgentMcpServer,
  cwd: string,
): Effect.Effect<McpServerCheck, never, ChildProcessSpawner.ChildProcessSpawner> => {
  const wait = server.type === "stdio" ? LOCAL_WAIT : REMOTE_WAIT
  const check =
    server.type === "stdio"
      ? Effect.flatMap(stdioPeer(server, cwd), countTools)
      : server.type === "sse"
        ? checkEvents(server.url, server.headers)
        : countTools(httpPeer(server.url, server.headers))
  return check.pipe(
    Effect.scoped,
    Effect.timeoutOrElse({
      duration: wait,
      orElse: () => Effect.fail(failed(`It did not answer within ${wait}.`)),
    }),
    Effect.catch((error): Effect.Effect<McpServerCheck> =>
      Effect.succeed(
        error.signIn === true
          ? { _tag: "NeedsSignIn", offered: false }
          : { _tag: "Failed", reason: error.reason },
      ),
    ),
  )
}
