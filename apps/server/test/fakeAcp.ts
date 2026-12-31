import { Deferred, Effect } from "effect"
import { AcpFailed, type AgentMessage } from "../src/acp/Connection.ts"
import type { InitializeResponse } from "../src/acp/protocol.ts"
import type { AcpConnect } from "../src/agent/AcpRunner.ts"

export interface Call {
  readonly method: string
  readonly params: Record<string, unknown>
}

export const SESSION = "session-1"

export const fakeAgent = (agent: InitializeResponse = {}) =>
  Effect.gen(function* () {
    const calls: Array<Call> = []
    const notified: Array<Call> = []
    const prompts: Array<Deferred.Deferred<unknown, AcpFailed>> = []
    const stopped = yield* Deferred.make<never, AcpFailed>()
    let onRequest: ((request: AgentMessage) => Effect.Effect<unknown, AcpFailed>) | undefined
    let onNotification: ((notification: AgentMessage) => Effect.Effect<void>) | undefined

    const answers: Record<string, () => unknown> = {
      "session/new": () => ({
        sessionId: SESSION,
        configOptions: [
          { id: "model", category: "model", type: "select", currentValue: "auto", options: [] },
          { id: "effortLevel", type: "select", currentValue: "medium", options: [] },
        ],
      }),
      "session/set_config_option": () => ({}),
    }

    const connect: AcpConnect = (options) =>
      Effect.sync(() => {
        onRequest = options.onRequest
        onNotification = options.onNotification
        return {
          agent,
          stopped: Deferred.await(stopped),
          notify: (method, params) =>
            Effect.sync(() => {
              notified.push({ method, params: (params ?? {}) as Record<string, unknown> })
            }),
          request: (method, params) =>
            Effect.gen(function* () {
              calls.push({ method, params: (params ?? {}) as Record<string, unknown> })
              if (method !== "session/prompt") return answers[method]?.() ?? {}
              const turn = yield* Deferred.make<unknown, AcpFailed>()
              prompts.push(turn)
              return yield* Deferred.await(turn)
            }),
        }
      })

    return {
      connect,
      answers,
      calls,
      notified,
      called: (method: string) => calls.filter((call) => call.method === method),
      update: (sessionUpdate: string, fields: Record<string, unknown> = {}, sessionId = SESSION) =>
        Effect.suspend(() => {
          if (onNotification === undefined) return Effect.die("the agent is not connected yet")
          return onNotification({
            method: "session/update",
            params: { sessionId, update: { sessionUpdate, ...fields } },
          })
        }),
      ask: (method: string, params: Record<string, unknown>) =>
        Effect.suspend(() => {
          if (onRequest === undefined) return Effect.die("the agent is not connected yet")
          return onRequest({ method, params: { sessionId: SESSION, ...params } })
        }),
      endTurn: (result: unknown = { stopReason: "end_turn" }) =>
        Effect.suspend(() => {
          const turn = prompts.shift()
          return turn === undefined
            ? Effect.die("no turn is running")
            : Deferred.succeed(turn, result)
        }),
      failTurn: (reason: string) =>
        Effect.suspend(() => {
          const turn = prompts.shift()
          return turn === undefined
            ? Effect.die("no turn is running")
            : Deferred.fail(turn, new AcpFailed({ reason }))
        }),
      stop: (reason: string) => Deferred.fail(stopped, new AcpFailed({ reason })),
    }
  })
