import type { Session, SessionStatus } from "@humanity/contracts"

/** The runs of one prompt that are still in the race with this thread, or only the thread itself. */
export const runsOf = (session: Session, all: ReadonlyArray<Session>): ReadonlyArray<Session> => {
  if (session.groupId == null || session.status === "ended") return [session]
  const runs = all.filter((other) => runKey(other) === runKey(session))
  return runs.length === 0 ? [session] : runs
}

/** Every run of a prompt, ended ones too, in the order they were started. */
export const groupRuns = (groupId: string, all: ReadonlyArray<Session>): ReadonlyArray<Session> =>
  all
    .filter((session) => session.groupId === groupId)
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))

const runKey = (session: Session): string | undefined =>
  session.groupId == null || session.status === "ended"
    ? undefined
    : `${session.groupId}:${session.archivedAt == null ? "open" : "archived"}`

const URGENCY: ReadonlyArray<SessionStatus> = ["waiting_for_human", "error", "running"]

const rank = (session: Session): number => {
  const urgent = URGENCY.indexOf(session.status)
  return urgent === -1 ? URGENCY.length + (session.unreadAt == null ? 1 : 0) : urgent
}

const before = (a: Session, b: Session): boolean =>
  rank(a) - rank(b) < 0 || (rank(a) === rank(b) && a.createdAt < b.createdAt)

/** One entry for all the runs of a prompt until one is kept: the run that wants you most. */
export const foldRunsBy = <Item>(
  items: ReadonlyArray<Item>,
  sessionOf: (item: Item) => Session,
): ReadonlyArray<Item> => {
  const heads = new Map<string, Session>()
  for (const item of items) {
    const session = sessionOf(item)
    const key = runKey(session)
    if (key === undefined) continue
    const head = heads.get(key)
    if (head === undefined || before(session, head)) heads.set(key, session)
  }
  return items.filter((item) => {
    const key = runKey(sessionOf(item))
    return key === undefined || heads.get(key)?.id === sessionOf(item).id
  })
}

export const foldRuns = (sessions: ReadonlyArray<Session>): ReadonlyArray<Session> =>
  foldRunsBy(sessions, (session) => session)

const MODEL_MARK = " · "

/** The name the runs share: each run's own title ends in its model. */
export const runsTitle = (runs: ReadonlyArray<Pick<Session, "title">>): string => {
  const [first] = runs
  if (first === undefined) return ""
  const end = first.title.lastIndexOf(MODEL_MARK)
  if (runs.length < 2 || end <= 0) return first.title
  const shared = first.title.slice(0, end)
  return runs.every(({ title }) => title.startsWith(shared + MODEL_MARK)) ? shared : first.title
}

/** A run's title under a new shared name. */
export const renamedRun = (
  run: Pick<Session, "title">,
  runs: ReadonlyArray<Pick<Session, "title">>,
  name: string,
): string => {
  const shared = runsTitle(runs)
  return runs.length > 1 && run.title.startsWith(shared + MODEL_MARK)
    ? name + run.title.slice(shared.length)
    : name
}
