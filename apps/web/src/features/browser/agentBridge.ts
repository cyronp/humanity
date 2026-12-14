import {
  type PreviewAgentAction,
  type PreviewAgentOutcome,
  type PreviewAgentRequest,
  SessionId,
} from "@humanity/contracts"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Effect, Schedule, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { useEffect, useRef } from "react"
import { HumanityClient } from "@/lib/rpc"
import { requestBrowserPanel } from "./browser.ts"

export type PreviewExecutor = (action: PreviewAgentAction) => Promise<PreviewAgentOutcome>

const executors = new Map<string, PreviewExecutor>()
const waiters = new Set<() => void>()

export const registerPreviewExecutor = (sessionId: string, executor: PreviewExecutor) => {
  executors.set(sessionId, executor)
  for (const waiter of waiters) waiter()
  return () => {
    if (executors.get(sessionId) === executor) executors.delete(sessionId)
  }
}

const OPEN_PANEL_MS = 8_000

const refused = (reason: string): PreviewAgentOutcome => ({ _tag: "Refused", reason })

const executorSoon = (sessionId: string, waitMs: number) =>
  new Promise<PreviewExecutor | undefined>((resolve) => {
    const found = executors.get(sessionId)
    if (found !== undefined) return resolve(found)
    const done = (executor: PreviewExecutor | undefined) => {
      clearTimeout(timer)
      waiters.delete(check)
      resolve(executor)
    }
    const check = () => {
      const executor = executors.get(sessionId)
      if (executor !== undefined) done(executor)
    }
    const timer = setTimeout(() => done(undefined), waitMs)
    waiters.add(check)
  })

export const runPreviewAction = async (
  sessionId: string,
  action: PreviewAgentAction,
): Promise<PreviewAgentOutcome> => {
  let executor = executors.get(sessionId)
  if (executor === undefined && action._tag === "Navigate" && requestBrowserPanel()) {
    executor = await executorSoon(sessionId, OPEN_PANEL_MS)
  }
  if (executor === undefined) {
    return refused(
      action._tag === "Navigate"
        ? "The thread's Browser could not be opened: the thread is not on screen in Humanity."
        : "The thread's Browser is not open. preview_navigate opens it on a page.",
    )
  }
  try {
    return await executor(action)
  } catch (error) {
    return refused(
      `The Browser could not do it: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

const RECENT_REQUESTS = 20

const agentRequestsAtom = Atom.family((sessionId: string) =>
  HumanityClient.runtime.atom(
    Stream.unwrap(
      HumanityClient.use((client) =>
        Effect.succeed(client("Preview.agentRequests", { sessionId: SessionId.make(sessionId) })),
      ),
    ).pipe(
      Stream.scan(
        (): ReadonlyArray<PreviewAgentRequest> => [],
        (recent, request) => [...recent, request].slice(-RECENT_REQUESTS),
      ),
      Stream.retry(Schedule.spaced("1 second")),
    ),
  ),
)

const agentReplyAtom = HumanityClient.mutation("Preview.agentReply")

export const usePreviewAgent = (sessionId: string) => {
  const result = useAtomValue(agentRequestsAtom(sessionId))
  const reply = useAtomSet(agentReplyAtom, { mode: "promiseExit" })
  const handled = useRef(new Set<string>())
  const requests = AsyncResult.isSuccess(result) ? result.value : []
  useEffect(() => {
    for (const request of requests) {
      if (handled.current.has(request.id)) continue
      handled.current.add(request.id)
      void runPreviewAction(sessionId, request.action).then((outcome) =>
        reply({ payload: { requestId: request.id, outcome } }),
      )
    }
  }, [requests, sessionId, reply])
}
