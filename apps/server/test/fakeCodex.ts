import { type Cause, Effect, Queue, Stream } from "effect"
import type { CodexConnect } from "../src/agent/CodexRunner.ts"
import type { CodexFailed, ServerMessage, ServerReply } from "../src/codex/AppServer.ts"
import type { Call } from "./fakeAcp.ts"

export const fakeCodex = Effect.gen(function* () {
  const notifications = yield* Queue.unbounded<ServerMessage, CodexFailed | Cause.Done>()
  const calls: Array<Call> = []
  let onRequest: ((request: ServerMessage) => Effect.Effect<ServerReply, CodexFailed>) | undefined
  let onNotification: ((notification: ServerMessage) => Effect.Effect<void>) | undefined
  let turns = 0

  const answers: Record<string, () => unknown> = {
    "config/read": () => ({ config: { mcp_servers: { figma: { url: "https://mcp.figma.com" } } } }),
    "thread/start": () => ({ thread: { id: "thread-1" }, model: "gpt-test" }),
    "thread/resume": () => ({ thread: { id: "thread-1" }, model: "gpt-test" }),
    "turn/start": () => ({ turn: { id: `turn-${++turns}` } }),
  }

  const connect: CodexConnect = (options) =>
    Effect.sync(() => {
      onRequest = options.onRequest
      onNotification = options.onNotification
      return {
        cliVersion: "0.0.0",
        codexHome: undefined,
        notifications: Stream.fromQueue(notifications),
        request: (method, params) =>
          Effect.sync(() => {
            calls.push({ method, params: (params ?? {}) as Record<string, unknown> })
            return answers[method]?.() ?? {}
          }),
      }
    })

  return {
    connect,
    answers,
    calls,
    called: (method: string) => calls.filter((call) => call.method === method),
    notify: (method: string, params: Record<string, unknown>) =>
      Effect.suspend(() => {
        const message = { method, params: { threadId: "thread-1", ...params } }
        return Effect.andThen(
          onNotification?.(message) ?? Effect.void,
          Queue.offer(notifications, message),
        )
      }),
    ask: (method: string, params: Record<string, unknown>) =>
      Effect.suspend(() => {
        if (onRequest === undefined) return Effect.die("Codex is not connected yet")
        return onRequest({ method, params: { threadId: "thread-1", ...params } })
      }),
    stop: (failure: CodexFailed) => Queue.fail(notifications, failure),
    endTurn: (id: string, status = "completed") =>
      Queue.offer(notifications, {
        method: "turn/completed",
        params: { threadId: "thread-1", turn: { id, status, error: null, durationMs: 5 } },
      }),
  }
})
