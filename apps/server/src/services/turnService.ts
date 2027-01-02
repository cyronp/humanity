import type { AgentCommand, SessionStatus } from "@humanity/contracts"
import type { McpUpstream } from "../mcp/McpSignIn.ts"
import { type Deferred, Effect, Option, type Scope, type Semaphore } from "effect"
import type { AgentExtensions, AgentRun, RemoteMcpServer } from "../agent/AgentRunner.ts"
import type { LogUnreadable } from "../agent/unreadable.ts"
import { type TrackedTasks, runningTasksOf } from "../agent/runningTasks.ts"
import type { SessionRepo } from "../db/SessionRepo.ts"
import type { SessionEvents } from "./SessionEvents.ts"
import { capabilitiesOf } from "./providerSession.ts"
export interface StartedWith {
  readonly repoServersOff: ReadonlyArray<string>
  readonly skillsOff: ReadonlyArray<string>
  readonly plugins: ReadonlyArray<string>
}

export interface ActiveRun {
  readonly run: AgentRun
  readonly scope: Scope.Closeable
  interrupted: boolean
  settled?: Deferred.Deferred<void>
  afterStop?: string
  readonly logUnreadable: LogUnreadable
  initSeen: boolean
  answeredBy: string | undefined
  readonly denied: Set<string>
  readonly usageLock: Semaphore.Semaphore
  extensionsVersion: number
  servers: AgentExtensions["mcpServers"]
  readonly presetServers: ReadonlyArray<string>
  readonly humanity: RemoteMcpServer | undefined
  /** What its gateway reaches. Kept in step with `servers`. */
  readonly upstreams: Map<string, McpUpstream>
  readonly presetSkills: ReadonlySet<string>
  /** What the agent takes only as it starts. */
  readonly startedWith: StartedWith
  handoffSent: boolean
  forking: boolean
  inTurn: boolean
  skipAutoVerify: boolean
  tasks: TrackedTasks
  endedTask: string | undefined
  suggestion: string | null
  commands: ReadonlyArray<AgentCommand> | undefined
}

export function makeTurnService({
  repo,
  events,
  active,
  now,
  pauseGoal,
}: {
  readonly repo: SessionRepo["Service"]
  readonly events: SessionEvents["Service"]
  readonly active: ReadonlyMap<string, ActiveRun>
  readonly now: Effect.Effect<string>
  readonly pauseGoal: (id: string) => Effect.Effect<void>
}) {
  const setStatus = (sessionId: string, status: SessionStatus, error: string | null = null) =>
    Effect.gen(function* () {
      const at = yield* now
      if (status === "idle" || status === "waiting_for_human" || status === "error") {
        yield* repo.markTurnUnread(sessionId, at)
      }
      if (status === "error" || status === "interrupted" || status === "ended")
        yield* pauseGoal(sessionId)
      yield* repo.update(sessionId, { status, updatedAt: at })
      const run = active.get(sessionId)?.run
      const current =
        run && status === "running" ? Option.getOrUndefined(yield* repo.get(sessionId)) : undefined
      yield* events.publish(sessionId, {
        _tag: "SessionStatusChanged",
        status,
        error,
        ...(run && current ? { capabilities: capabilitiesOf(current.provider, run) } : {}),
      })
      yield* events.publishListChanged
    })

  const setTasks = (sessionId: string, state: ActiveRun, tasks: TrackedTasks) =>
    Effect.suspend(() => {
      if (tasks === state.tasks) return Effect.void
      state.tasks = tasks
      return events.publish(sessionId, {
        _tag: "TasksChanged",
        tasks: runningTasksOf(tasks),
      })
    })

  const setSuggestion = (sessionId: string, state: ActiveRun, suggestion: string | null) =>
    Effect.suspend(() => {
      if (suggestion === state.suggestion) return Effect.void
      state.suggestion = suggestion
      return events.publish(sessionId, { _tag: "SuggestionChanged", suggestion })
    })

  const beginTurn = (sessionId: string, state: ActiveRun) =>
    Effect.suspend(() => {
      state.interrupted = false
      state.inTurn = true
      state.skipAutoVerify = false
      return setSuggestion(sessionId, state, null)
    })

  return { setStatus, setTasks, setSuggestion, beginTurn }
}
