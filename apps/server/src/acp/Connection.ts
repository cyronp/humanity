import { Data, Deferred, Effect, Fiber, Option, Queue, type Scope, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { InitializeResponse, PROTOCOL_VERSION } from "./protocol.ts"
import { decode, isRecord } from "../unknown.ts"
import { APP_VERSION } from "../version.ts"

export class AcpFailed extends Data.TaggedError("AcpFailed")<{
  readonly reason: string
  readonly unsupported?: boolean
  readonly code?: number | undefined
}> {}

export interface AgentMessage {
  readonly method: string
  readonly params: unknown
}

export interface AcpConnection {
  readonly agent: InitializeResponse
  readonly request: (method: string, params?: unknown) => Effect.Effect<unknown, AcpFailed>
  readonly notify: (method: string, params?: unknown) => Effect.Effect<void>
  readonly stopped: Effect.Effect<never, AcpFailed>
}

export interface AcpConnectionOptions {
  readonly product: string
  readonly executable: string
  readonly args: ReadonlyArray<string>
  readonly cwd: string
  readonly env: Record<string, string>
  readonly onRequest: (request: AgentMessage) => Effect.Effect<unknown, AcpFailed>
  readonly onNotification: (notification: AgentMessage) => Effect.Effect<void>
}

const HANDSHAKE_TIMEOUT = "30 seconds"

/** The code ACP gives an agent for "sign in first". */
export const AUTH_REQUIRED = -32000

const METHOD_NOT_FOUND = -32601
const INTERNAL_ERROR = -32603

const parseLine = (line: string): Record<string, unknown> | undefined => {
  try {
    const parsed: unknown = JSON.parse(line)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

const decodeInitialize = decode(InitializeResponse)

const errorReason = (error: unknown): string => {
  if (!isRecord(error) || typeof error["message"] !== "string") return JSON.stringify(error)
  const { message, data } = error
  const detail = isRecord(data) ? (data["details"] ?? data["message"]) : data
  return typeof detail !== "string" || detail.trim() === "" || message.includes(detail)
    ? message
    : `${message}: ${detail}`
}

export const connectAcp = (
  options: AcpConnectionOptions,
): Effect.Effect<AcpConnection, AcpFailed, Scope.Scope | ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* () {
    const { product } = options
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const scope = yield* Effect.scope
    const outbound = yield* Queue.unbounded<string>()
    const pending = new Map<number, Deferred.Deferred<unknown, AcpFailed>>()
    const stopped = yield* Deferred.make<never, AcpFailed>()
    const stderrTail: Array<string> = []
    let nextId = 1
    let failure: AcpFailed | undefined

    const handle = yield* spawner
      .spawn(
        ChildProcess.make(options.executable, [...options.args], {
          cwd: options.cwd,
          env: options.env,
          stdin: Stream.fromQueue(outbound).pipe(
            Stream.map((line) => `${line}\n`),
            Stream.encodeText,
          ),
        }),
      )
      .pipe(
        Effect.mapError(
          (cause) => new AcpFailed({ reason: `${product} could not be started: ${String(cause)}` }),
        ),
      )

    const send = (message: Record<string, unknown>) =>
      Queue.offer(outbound, JSON.stringify({ jsonrpc: "2.0", ...message })).pipe(Effect.asVoid)

    const answer = (id: unknown, request: AgentMessage) =>
      options.onRequest(request).pipe(
        Effect.catchDefect((defect) =>
          Effect.logWarning("acp request not answered", defect).pipe(
            Effect.andThen(
              Effect.fail(
                new AcpFailed({ reason: `Humanity could not answer ${request.method}.` }),
              ),
            ),
          ),
        ),
        Effect.matchEffect({
          onSuccess: (result) => send({ id, result }),
          onFailure: (error) =>
            send({
              id,
              error: {
                code: error.unsupported === true ? METHOD_NOT_FOUND : INTERNAL_ERROR,
                message: error.reason,
              },
            }),
        }),
      )

    const dispatch = (line: string) =>
      Effect.gen(function* () {
        const message = parseLine(line)
        if (message === undefined) return
        const { id, method } = message
        if (typeof method === "string") {
          const incoming: AgentMessage = { method, params: message["params"] }
          if (id === undefined || id === null) yield* options.onNotification(incoming)
          else yield* Effect.forkIn(answer(id, incoming), scope)
          return
        }
        if (typeof id !== "number") return
        const waiter = pending.get(id)
        if (waiter === undefined) return
        pending.delete(id)
        const error = message["error"]
        if (error === undefined || error === null) {
          yield* Deferred.succeed(waiter, message["result"])
        } else {
          yield* Deferred.fail(
            waiter,
            new AcpFailed({
              reason: errorReason(error),
              code:
                isRecord(error) && typeof error["code"] === "number" ? error["code"] : undefined,
            }),
          )
        }
      })

    const stop = Effect.gen(function* () {
      const detail = stderrTail.join("\n").trim()
      const stoppedBecause = new AcpFailed({
        reason:
          detail === ""
            ? `${product} stopped unexpectedly.`
            : `${product} stopped unexpectedly.\n${detail}`,
      })
      failure = stoppedBecause
      for (const waiter of pending.values()) yield* Deferred.fail(waiter, stoppedBecause)
      pending.clear()
      yield* Deferred.fail(stopped, stoppedBecause)
    })

    const lastWords = yield* handle.stderr.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        Effect.gen(function* () {
          stderrTail.push(line)
          if (stderrTail.length > 3) stderrTail.shift()
          yield* Effect.logDebug("acp stderr", line)
        }),
      ),
      Effect.ignore,
      Effect.forkIn(scope),
    )

    yield* handle.stdout.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        dispatch(line).pipe(
          Effect.catchDefect((defect) => Effect.logWarning("acp message not handled", defect)),
        ),
      ),
      Effect.ignore,
      // What it said last can arrive after its output closed.
      Effect.andThen(Fiber.await(lastWords).pipe(Effect.timeoutOption("1 second"))),
      Effect.andThen(stop),
      Effect.forkIn(scope),
    )

    const request = (method: string, params?: unknown) =>
      Effect.suspend(() => {
        if (failure !== undefined) return Effect.fail(failure)
        const id = nextId++
        return Effect.gen(function* () {
          const waiter = yield* Deferred.make<unknown, AcpFailed>()
          pending.set(id, waiter)
          yield* send(params === undefined ? { id, method } : { id, method, params })
          return yield* Deferred.await(waiter)
        }).pipe(Effect.ensuring(Effect.sync(() => pending.delete(id))))
      })

    const initialized = yield* request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      clientInfo: { name: "humanity", title: "Humanity", version: APP_VERSION },
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        auth: { terminal: true },
        elicitation: { form: {}, url: {} },
      },
    }).pipe(
      Effect.timeoutOrElse({
        duration: HANDSHAKE_TIMEOUT,
        orElse: () =>
          Effect.fail(
            new AcpFailed({ reason: `${product} did not answer within ${HANDSHAKE_TIMEOUT}.` }),
          ),
      }),
    )

    const agent = Option.getOrElse(decodeInitialize(initialized), (): InitializeResponse => ({}))
    const speaks = agent.protocolVersion
    if (typeof speaks === "number" && speaks !== PROTOCOL_VERSION) {
      yield* Effect.logWarning(
        `${product} speaks ACP version ${speaks}; Humanity asked for ${PROTOCOL_VERSION}.`,
      )
    }

    return {
      agent,
      request,
      notify: (method: string, params?: unknown) =>
        send(params === undefined ? { method } : { method, params }),
      stopped: Deferred.await(stopped),
    } satisfies AcpConnection
  })
