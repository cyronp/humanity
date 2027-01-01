import { type Approval, attentionLevel, type Session } from "@humanity/contracts"
import type { TelemetryById } from "@/features/attention/nextThread"
import { type NowKind, type ThreadNow, threadNow } from "@/features/sidebar/threadNow"
import { approvalSession } from "@/features/telemetry/atoms"

export type MemberState = "asks" | "failed" | "working" | "review" | "later" | "stopped" | "done"

export interface Member {
  readonly session: Session
  readonly state: MemberState
  readonly line: ThreadNow | undefined
  readonly requests: ReadonlyArray<Approval>
}

type Team = ReadonlyArray<Member>

const openedCache = new WeakMap<
  ReadonlyArray<Session>,
  ReadonlyMap<string, ReadonlyArray<Session>>
>()

/** The threads each thread opened, cached per list of threads. */
const openedByThread = (sessions: ReadonlyArray<Session>) => {
  const cached = openedCache.get(sessions)
  if (cached !== undefined) return cached
  const opened = new Map<string, Array<Session>>()
  for (const session of sessions) {
    if (session.parentId == null || session.relation !== "opened") continue
    const siblings = opened.get(session.parentId)
    if (siblings === undefined) opened.set(session.parentId, [session])
    else siblings.push(session)
  }
  openedCache.set(sessions, opened)
  return opened
}

/** Every thread a lead opened, and the ones those opened, that is neither archived nor ended. */
export const teamSessions = (
  leadId: string,
  sessions: ReadonlyArray<Session>,
): ReadonlyArray<Session> => {
  const opened = openedByThread(sessions)
  const found: Array<Session> = []
  const seen = new Set([leadId])
  const visit = (id: string) => {
    for (const session of opened.get(id) ?? []) {
      if (seen.has(session.id)) continue
      seen.add(session.id)
      if (session.archivedAt == null && session.status !== "ended") found.push(session)
      visit(session.id)
    }
  }
  visit(leadId)
  return found.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
}

const stateOf = (session: Session, telemetry: TelemetryById): MemberState => {
  if (session.status === "waiting_for_human") return "asks"
  if (session.startsAfter !== undefined) return "later"
  switch (attentionLevel(session, telemetry.get(session.id))) {
    case "needs-you":
      return "failed"
    case "working":
      return "working"
    case "review":
      return "review"
    case "recent":
      return session.status === "interrupted" ? "stopped" : "done"
  }
}

export const teamOf = (
  leadId: string,
  sessions: ReadonlyArray<Session>,
  telemetry: TelemetryById,
  approvals: ReadonlyArray<Approval>,
): Team =>
  teamSessions(leadId, sessions).map((session) => {
    const requests = approvals.filter((approval) => approvalSession(approval) === session.id)
    return {
      session,
      requests,
      state: stateOf(session, telemetry),
      line: threadNow(session, telemetry.get(session.id), requests),
    }
  })

const WORDS: ReadonlyArray<{
  readonly state: MemberState
  readonly kind: NowKind
  readonly say: (count: number) => string
}> = [
  { state: "asks", kind: "question", say: (count) => `${count} ${count === 1 ? "asks" : "ask"}` },
  { state: "failed", kind: "error", say: (count) => `${count} failed` },
  { state: "working", kind: "agents", say: (count) => `${count} working` },
  { state: "review", kind: "review", say: (count) => `${count} to review` },
  { state: "later", kind: "later", say: (count) => `${count} not started` },
  { state: "stopped", kind: "stopped", say: (count) => `${count} stopped` },
]

export const teamFacts = (
  team: Team,
  states: ReadonlyArray<MemberState> = WORDS.map(({ state }) => state),
): ReadonlyArray<{ readonly kind: NowKind; readonly text: string }> =>
  WORDS.flatMap(({ state, kind, say }) => {
    const count = team.filter((member) => member.state === state).length
    return count === 0 || !states.includes(state) ? [] : [{ kind, text: say(count) }]
  })

/** What a lead's row says: its own news first, unless its team needs the human more. */
export const leadLine = (
  lead: Session,
  own: ThreadNow | undefined,
  team: Team,
  telemetry: TelemetryById,
): ThreadNow | undefined => {
  if (attentionLevel(lead, telemetry.get(lead.id)) === "needs-you") return own
  const needsYou = team.some(({ state }) => state === "asks" || state === "failed")
  if (lead.status === "running" && !needsYou) return own
  const [first, ...rest] = teamFacts(team)
  if (first === undefined || first.kind === "stopped") return own
  return {
    kind: first.kind,
    word: first.text,
    detail: rest.map(({ text }) => text).join(", "),
    more: 0,
  }
}
