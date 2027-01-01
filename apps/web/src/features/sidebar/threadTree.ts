import type { Session, SessionStatus } from "@humanity/contracts"
import type { Thread } from "./threadFilter.ts"

export interface ThreadNode {
  readonly thread: Thread
  readonly depth: number
  /** How many threads below were opened by this one or by its team. Set once teams are folded. */
  readonly team?: number
}

export const MAX_NESTING = 3

export const threadTree = (shown: ReadonlyArray<Thread>): ReadonlyArray<ThreadNode> => {
  const ids = new Set(shown.map((thread) => thread.session.id))
  const children = new Map<string, Array<Thread>>()
  const roots: Array<Thread> = []
  for (const thread of shown) {
    const parentId = thread.session.parentId
    if (parentId != null && parentId !== thread.session.id && ids.has(parentId)) {
      const siblings = children.get(parentId) ?? []
      siblings.push(thread)
      children.set(parentId, siblings)
    } else {
      roots.push(thread)
    }
  }
  const nodes: Array<ThreadNode> = []
  const placed = new Set<string>()
  const visit = (thread: Thread, depth: number) => {
    if (placed.has(thread.session.id)) return
    placed.add(thread.session.id)
    nodes.push({ thread, depth: Math.min(depth, MAX_NESTING) })
    for (const child of children.get(thread.session.id) ?? []) visit(child, depth + 1)
  }
  for (const root of roots) visit(root, 0)
  for (const thread of shown) visit(thread, 0)
  return nodes
}

/** Leaves out the threads a lead opened, unless the lead is unfolded. */
export const foldTeams = (
  nodes: ReadonlyArray<ThreadNode>,
  unfolded: ReadonlySet<string>,
): ReadonlyArray<ThreadNode> => {
  const byId = new Map(nodes.map((node) => [node.thread.session.id as string, node]))
  const teams = new Map<string, number>()
  const isHidden = (session: Session): boolean => {
    let hidden = false
    const seen = new Set<string>()
    for (let at = session; !seen.has(at.id);) {
      seen.add(at.id)
      const parent = at.parentId == null ? undefined : byId.get(at.parentId)
      if (parent === undefined) break
      const { session: lead } = parent.thread
      if (at.relation === "opened") {
        teams.set(lead.id, (teams.get(lead.id) ?? 0) + 1)
        if (!unfolded.has(lead.id)) hidden = true
      }
      at = lead
    }
    return hidden
  }
  const shown = nodes.filter(({ thread }) => !isHidden(thread.session))
  return shown.map((node) => {
    const team = teams.get(node.thread.session.id)
    return team === undefined ? node : { ...node, team }
  })
}

/** The threads above one, whose teams have to be unfolded for it to show. */
export const ancestorsOf = (
  sessionId: string | undefined,
  sessions: ReadonlyArray<Session>,
): ReadonlyArray<string> => {
  const byId = new Map(sessions.map((session) => [session.id as string, session]))
  const found = new Set<string>()
  for (let at = byId.get(sessionId ?? "")?.parentId; at != null && !found.has(at);) {
    found.add(at)
    at = byId.get(at)?.parentId
  }
  return [...found]
}

const URGENCY: ReadonlyArray<SessionStatus> = ["waiting_for_human", "error", "running"]

const urgencyRank = (status: SessionStatus): number => URGENCY.indexOf(status)

const moreUrgent = (
  current: SessionStatus | undefined,
  candidate: SessionStatus | undefined,
): SessionStatus | undefined => {
  if (candidate === undefined) return current
  const candidateRank = urgencyRank(candidate)
  if (candidateRank === -1) return current
  if (current === undefined) return candidate
  return candidateRank < urgencyRank(current) ? candidate : current
}

const attentionCache = new WeakMap<ReadonlyArray<Session>, ReadonlyMap<string, SessionStatus>>()

/** Precomputes the most urgent descendant status for every session in O(N), cached per array. */
export const childAttentionMap = (
  sessions: ReadonlyArray<Session>,
): ReadonlyMap<string, SessionStatus> => {
  const cached = attentionCache.get(sessions)
  if (cached !== undefined) return cached
  const byParent = new Map<string, Array<Session>>()
  for (const session of sessions) {
    if (session.parentId == null) continue
    const siblings = byParent.get(session.parentId)
    if (siblings === undefined) byParent.set(session.parentId, [session])
    else siblings.push(session)
  }
  const result = new Map<string, SessionStatus>()
  const memo = new Map<string, SessionStatus | undefined>()
  const visiting = new Set<string>()

  const resolve = (sessionId: string): SessionStatus | undefined => {
    if (memo.has(sessionId)) return memo.get(sessionId)
    if (visiting.has(sessionId)) return undefined
    visiting.add(sessionId)
    let best: SessionStatus | undefined
    const children = byParent.get(sessionId)
    if (children !== undefined) {
      for (const child of children) {
        best = moreUrgent(best, child.status)
        if (best === URGENCY[0]) break
        best = moreUrgent(best, resolve(child.id))
        if (best === URGENCY[0]) break
      }
    }
    visiting.delete(sessionId)
    memo.set(sessionId, best)
    if (best !== undefined) result.set(sessionId, best)
    return best
  }

  for (const parentId of byParent.keys()) resolve(parentId)
  attentionCache.set(sessions, result)
  return result
}

export const childAttention = (
  sessionId: string,
  sessions: ReadonlyArray<Session>,
): SessionStatus | undefined => childAttentionMap(sessions).get(sessionId)
