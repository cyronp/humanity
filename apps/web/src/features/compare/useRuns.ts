import { useAtomValue } from "@effect/atom-react"
import { MAX_THREAD_TITLE, type Session, type SessionId } from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { useMemo } from "react"
import { allSessionsAtom } from "@/features/session/atoms"
import { registry } from "@/lib/registry"
import { groupRuns, renamedRun, runsOf } from "./runs.ts"

const NO_SESSIONS: ReadonlyArray<Session> = []
const EMPTY_RUN_MAP: ReadonlyMap<string, ReadonlyArray<Session>> = new Map()

const runKeyOf = (session: Session): string | undefined =>
  session.groupId == null || session.status === "ended"
    ? undefined
    : `${session.groupId}:${session.archivedAt == null ? "open" : "archived"}`

const runsByKeyAtom = Atom.map(
  allSessionsAtom,
  (result): ReadonlyMap<string, ReadonlyArray<Session>> => {
    if (!AsyncResult.isSuccess(result)) return EMPTY_RUN_MAP
    const map = new Map<string, Array<Session>>()
    for (const session of result.value) {
      const key = runKeyOf(session)
      if (key === undefined) continue
      const list = map.get(key)
      if (list === undefined) map.set(key, [session])
      else list.push(session)
    }
    return map
  },
).pipe(Atom.keepAlive)

const runsForKeyAtom = Atom.family((key: string) =>
  key === ""
    ? Atom.make(NO_SESSIONS)
    : Atom.map(runsByKeyAtom, (map) => map.get(key) ?? NO_SESSIONS),
)

const useAllSessions = (): ReadonlyArray<Session> => {
  const sessions = useAtomValue(allSessionsAtom)
  return AsyncResult.isSuccess(sessions) ? sessions.value : NO_SESSIONS
}

export const useRunsOf = (session: Session | undefined): ReadonlyArray<Session> => {
  const key = session === undefined ? "" : (runKeyOf(session) ?? "")
  const grouped = useAtomValue(runsForKeyAtom(key))
  return useMemo(() => {
    if (session === undefined) return NO_SESSIONS
    if (key === "") return [session]
    return grouped.length === 0 ? [session] : grouped
  }, [session, key, grouped])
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
