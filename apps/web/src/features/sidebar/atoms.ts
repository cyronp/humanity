import type { SessionId } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { HumanityClient, keys } from "@/lib/rpc"
import { readClosedGroups } from "./sidebarGroups.ts"
import { readStoredFilter } from "./threadFilter.ts"

export const threadFilterAtom = Atom.make(readStoredFilter()).pipe(Atom.keepAlive)

export const closedGroupsAtom = Atom.make(readClosedGroups()).pipe(Atom.keepAlive)

export type GroupNaming =
  | { readonly mode: "new"; readonly parentId: string | null; readonly sessionId?: SessionId }
  | { readonly mode: "rename"; readonly groupId: string }

export const groupNamingAtom = Atom.make<GroupNaming | undefined>(undefined).pipe(Atom.keepAlive)

export const threadRenamingAtom = Atom.make<string | undefined>(undefined).pipe(Atom.keepAlive)

export const sidebarGroupsAtom = HumanityClient.query("Sessions.sidebarGroups", undefined, {
  reactivityKeys: [keys.sidebarGroups],
})

export const addSidebarGroupAtom = HumanityClient.mutation("Sessions.addSidebarGroup")
export const renameSidebarGroupAtom = HumanityClient.mutation("Sessions.renameSidebarGroup")
export const removeSidebarGroupAtom = HumanityClient.mutation("Sessions.removeSidebarGroup")
export const setSidebarGroupAtom = HumanityClient.mutation("Sessions.setSidebarGroup")

const NOTHING_SELECTED: ReadonlySet<string> = new Set<string>()

export const selectedThreadsAtom = Atom.make(NOTHING_SELECTED).pipe(Atom.keepAlive)

/** The leads whose threads the human chose to see in the sidebar. */
export const unfoldedTeamsAtom = Atom.make(NOTHING_SELECTED).pipe(Atom.keepAlive)

export const toggleSelected = (
  current: ReadonlySet<string>,
  sessionId: string,
): ReadonlySet<string> => {
  const next = new Set(current)
  if (next.has(sessionId)) next.delete(sessionId)
  else next.add(sessionId)
  return next
}
