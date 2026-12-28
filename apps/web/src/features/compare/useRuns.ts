import { useAtomValue } from "@effect/atom-react"
import { MAX_THREAD_TITLE, type Session, type SessionId } from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useMemo } from "react"
import { allSessionsAtom } from "@/features/session/atoms"
import { registry } from "@/lib/registry"
import { groupRuns, renamedRun, runsOf } from "./runs.ts"

const NO_SESSIONS: ReadonlyArray<Session> = []

const useAllSessions = (): ReadonlyArray<Session> => {
  const sessions = useAtomValue(allSessionsAtom)
  return AsyncResult.isSuccess(sessions) ? sessions.value : NO_SESSIONS
}

export const useRunsOf = (session: Session | undefined): ReadonlyArray<Session> => {
  const all = useAllSessions()
  return useMemo(() => (session === undefined ? NO_SESSIONS : runsOf(session, all)), [session, all])
}

export const useGroupRuns = (groupId: string): ReadonlyArray<Session> => {
  const all = useAllSessions()
  return useMemo(() => groupRuns(groupId, all), [groupId, all])
}

const runsNow = (sessionId: SessionId): ReadonlyArray<Session> => {
  const all = registry.get(allSessionsAtom)
  const sessions = AsyncResult.isSuccess(all) ? all.value : NO_SESSIONS
  const session = sessions.find(({ id }) => id === sessionId)
  return session === undefined ? NO_SESSIONS : runsOf(session, sessions)
}

type Outcome = Exit.Exit<unknown, unknown>

const oneByOne = async <Item>(
  items: ReadonlyArray<Item>,
  action: (item: Item) => Promise<Outcome>,
): Promise<Outcome> => {
  for (const item of items) {
    const exit = await action(item)
    if (Exit.isFailure(exit)) return exit
  }
  return Exit.void
}

/** The runs of a prompt read as one thread, so what is done to one is done to each. */
export const forRuns = (
  sessionId: SessionId,
  action: (runId: SessionId) => Promise<Outcome>,
): Promise<Outcome> =>
  oneByOne(
    runsNow(sessionId).map((run) => run.id),
    action,
  )

export const renameRuns = (
  sessionId: SessionId,
  name: string,
  rename: (runId: SessionId, title: string) => Promise<Outcome>,
): Promise<Outcome> => {
  const runs = runsNow(sessionId)
  return oneByOne(runs, (run) =>
    rename(run.id, renamedRun(run, runs, name).slice(0, MAX_THREAD_TITLE)),
  )
}
