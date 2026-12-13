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
