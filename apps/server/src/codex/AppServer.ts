import {
  type Cause,
  Data,
  Deferred,
  Effect,
  Fiber,
  Option,
  Queue,
  type Scope,
  Stream,
} from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { InitializeResponse, RequestResolved } from "./protocol.ts"
import { decode, isRecord } from "../unknown.ts"
import { APP_VERSION } from "../version.ts"

export class CodexFailed extends Data.TaggedError("CodexFailed")<{
  readonly reason: string
}> {}

export interface ServerMessage {
  readonly method: string
  readonly params: unknown
}

export interface ServerReply {
  readonly result: unknown
  readonly afterwards?: Effect.Effect<void>
}

export interface AppServer {
  readonly cliVersion: string | undefined
  readonly codexHome: string | undefined
  readonly request: (method: string, params?: unknown) => Effect.Effect<unknown, CodexFailed>
  readonly notifications: Stream.Stream<ServerMessage, CodexFailed>
}

export interface AppServerOptions {
  readonly executable: string
  readonly args?: ReadonlyArray<string> | undefined
  readonly cwd: string
  readonly env: Record<string, string>
  readonly onRequest: (request: ServerMessage) => Effect.Effect<ServerReply, CodexFailed>
  readonly onNotification?: ((notification: ServerMessage) => Effect.Effect<void>) | undefined
}

const HANDSHAKE_TIMEOUT = "30 seconds"
const INTERNAL_ERROR = -32603

const UNUSED_NOTIFICATIONS: ReadonlyArray<string> = [
  "item/fileChange/outputDelta",
  "item/reasoning/summaryPartAdded",
  "item/plan/delta",
  "turn/diff/updated",
]

const parseLine = (line: string): Record<string, unknown> | undefined => {
  try {
    const parsed: unknown = JSON.parse(line)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

export const cliVersionOf = (userAgent: string): string | undefined =>
  /^[^/\s]+\/(\S+)/.exec(userAgent)?.[1]

const decodeInitialize = decode(InitializeResponse)
const decodeResolved = decode(RequestResolved)

export const connectAppServer = (
  options: AppServerOptions,
): Effect.Effect<AppServer, CodexFailed, Scope.Scope | ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const scope = yield* Effect.scope
    const outbound = yield* Queue.unbounded<string>()
    const notifications = yield* Queue.unbounded<ServerMessage, CodexFailed | Cause.Done>()
    const pending = new Map<number, Deferred.Deferred<unknown, CodexFailed>>()
    const asking = new Map<unknown, Deferred.Deferred<void>>()
    const stderrTail: Array<string> = []
    let nextId = 1
    let stopped: CodexFailed | undefined

    const handle = yield* spawner
      .spawn(
        ChildProcess.make(options.executable, [...(options.args ?? []), "app-server"], {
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
          (cause) => new CodexFailed({ reason: `Codex could not be started: ${String(cause)}` }),
        ),
      )

    const send = (message: unknown) =>
      Queue.offer(outbound, JSON.stringify(message)).pipe(Effect.asVoid)

    const reply = (id: unknown, request: ServerMessage) =>
      options.onRequest(request).pipe(
        Effect.catchDefect((defect) =>
          Effect.logWarning("codex request not answered", defect).pipe(
            Effect.andThen(
              Effect.fail(
                new CodexFailed({ reason: `Humanity could not answer ${request.method}.` }),
              ),
            ),
          ),
        ),
        Effect.match({
          onSuccess: (given) => ({
            message: { id, result: given.result },
            afterwards: given.afterwards ?? Effect.void,
          }),
          onFailure: (error) => ({
            message: { id, error: { code: INTERNAL_ERROR, message: error.reason } },
            afterwards: Effect.void,
          }),
        }),
      )

    // Codex takes a request back when its turn stops or it settles the question itself.
    const answer = (id: unknown, request: ServerMessage, withdrawn: Deferred.Deferred<void>) =>
      Effect.gen(function* () {
        const given = yield* Effect.raceFirst(
          reply(id, request),
          Effect.as(Deferred.await(withdrawn), undefined),
        ).pipe(Effect.ensuring(Effect.sync(() => asking.delete(id))))
        if (given === undefined) return
        yield* send(given.message)
        yield* given.afterwards
      })

    const dispatch = (line: string) =>
      Effect.gen(function* () {
        const message = parseLine(line)
        if (message === undefined) return
        const { id, method } = message
        if (typeof method === "string") {
          const incoming: ServerMessage = { method, params: message["params"] }
          if (id === undefined || id === null) {
            if (method === "serverRequest/resolved") {
              const resolved = Option.getOrUndefined(decodeResolved(incoming.params))
              const withdrawn = asking.get(resolved?.requestId)
              if (withdrawn !== undefined) yield* Deferred.succeed(withdrawn, undefined)
            }
            if (options.onNotification !== undefined) yield* options.onNotification(incoming)
            yield* Queue.offer(notifications, incoming)
          } else {
            const withdrawn = yield* Deferred.make<void>()
            asking.set(id, withdrawn)
            yield* Effect.forkIn(answer(id, incoming, withdrawn), scope)
          }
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
          const detail = isRecord(error) ? error["message"] : undefined
          yield* Deferred.fail(
            waiter,
            new CodexFailed({
              reason: typeof detail === "string" ? detail : JSON.stringify(error),
            }),
          )
        }
      })

    const stop = Effect.gen(function* () {
      const detail = stderrTail.join("\n").trim()
      const failure = new CodexFailed({
        reason:
          detail === "" ? "Codex stopped unexpectedly." : `Codex stopped unexpectedly.\n${detail}`,
      })
      stopped = failure
      for (const waiter of pending.values()) yield* Deferred.fail(waiter, failure)
      pending.clear()
      yield* Queue.fail(notifications, failure)
    })

    const lastWords = yield* handle.stderr.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        Effect.gen(function* () {
          stderrTail.push(line)
          if (stderrTail.length > 3) stderrTail.shift()
          yield* Effect.logDebug("codex stderr", line)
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
          Effect.catchDefect((defect) => Effect.logWarning("codex message not handled", defect)),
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
        if (stopped !== undefined) return Effect.fail(stopped)
        const id = nextId++
        return Effect.gen(function* () {
          const waiter = yield* Deferred.make<unknown, CodexFailed>()
          pending.set(id, waiter)
          yield* send(params === undefined ? { id, method } : { id, method, params })
          return yield* Deferred.await(waiter)
        }).pipe(Effect.ensuring(Effect.sync(() => pending.delete(id))))
      })

    const initialized = yield* request("initialize", {
      clientInfo: { name: "humanity", title: "Humanity", version: APP_VERSION },
      capabilities: {
        experimentalApi: false,
        requestAttestation: false,
        optOutNotificationMethods: UNUSED_NOTIFICATIONS,
      },
    }).pipe(
      Effect.timeoutOrElse({
        duration: HANDSHAKE_TIMEOUT,
        orElse: () =>
          Effect.fail(
            new CodexFailed({ reason: `Codex did not answer within ${HANDSHAKE_TIMEOUT}.` }),
          ),
      }),
    )
    yield* send({ method: "initialized" })
    const info = Option.getOrUndefined(decodeInitialize(initialized))

    return {
      cliVersion: info === undefined ? undefined : cliVersionOf(info.userAgent),
      codexHome: info?.codexHome ?? undefined,
      request,
      notifications: Stream.fromQueue(notifications),
    } satisfies AppServer
  })
