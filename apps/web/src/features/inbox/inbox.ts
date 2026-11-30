import { useAtomValue } from "@effect/atom-react"
import { type Approval, QUESTION_TOOL, type Session, isPendingApproval } from "@humanity/contracts"
import { Effect, Schedule, Stream } from "effect"
import { Atom, AsyncResult } from "effect/reactivity"
import { HumanityClient } from "@/lib/rpc"
import { registry } from "@/lib/registry"

export const pendingApprovalsAtom = HumanityClient.runtime
  .atom(() =>
    Stream.unwrap(
      HumanityClient.use((client) => Effect.succeed(client("Approvals.watchPending", undefined))),
    ).pipe(Stream.retry(Schedule.spaced("1 second"))),
  )
  .pipe(Atom.keepAlive)

export interface InboxGroup {
  readonly session: Session
  readonly approvals: ReadonlyArray<Approval>
  readonly since: string
}

const sessionOf = (approval: Approval) =>
  approval._tag === "change" ? approval.change.sessionId : approval.confirmation.sessionId

const createdAt = (approval: Approval) =>
  approval._tag === "change" ? approval.change.createdAt : approval.confirmation.createdAt

export const isQuestion = (approval: Approval): boolean =>
  approval._tag === "confirmation" && approval.confirmation.toolName === QUESTION_TOOL

export const inboxGroups = (
  approvals: ReadonlyArray<Approval>,
  sessions: ReadonlyArray<Session>,
): ReadonlyArray<InboxGroup> => {
  const byId = new Map(sessions.map((session) => [session.id as string, session]))
  const groups = new Map<string, { session: Session; approvals: Array<Approval>; since: string }>()
  for (const approval of approvals) {
    if (!isPendingApproval(approval)) continue
    const session = byId.get(sessionOf(approval))
    if (session === undefined || session.status === "ended") continue
    const group = groups.get(session.id) ?? { session, approvals: [], since: createdAt(approval) }
    group.approvals.push(approval)
    if (createdAt(approval) < group.since) group.since = createdAt(approval)
    groups.set(session.id, group)
  }
  return [...groups.values()].sort((a, b) => a.since.localeCompare(b.since))
}

export const usePendingApprovals = (): ReadonlyArray<Approval> => {
  const result = useAtomValue(pendingApprovalsAtom)
  return AsyncResult.isSuccess(result) ? result.value : []
}

const openAtom = Atom.make(false).pipe(Atom.keepAlive)

export const openInbox = (): void => registry.set(openAtom, true)

export const closeInbox = (): void => registry.set(openAtom, false)

export const useInboxOpen = (): boolean => useAtomValue(openAtom)
