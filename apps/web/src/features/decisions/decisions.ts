import { useAtomValue } from "@effect/atom-react"
import type { ProjectId, SessionId } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { openSettings } from "@/features/settings/settings"
import { registry } from "@/lib/registry"
import { HumanityClient } from "@/lib/rpc"

export interface DecisionsScope {
  readonly projectId?: ProjectId | undefined
  readonly sessionId?: SessionId | undefined
  readonly view?: "permissions" | "architecture" | undefined
}

const EVERYTHING: DecisionsScope = {}

const scopeAtom = Atom.make(EVERYTHING).pipe(Atom.keepAlive)

export const openDecisions = (scope: DecisionsScope = EVERYTHING): void => {
  registry.set(scopeAtom, scope)
  openSettings("decisions")
}

export const showDecisionsOf = (scope: DecisionsScope): void => registry.set(scopeAtom, scope)

export const useDecisionsScope = (): DecisionsScope => useAtomValue(scopeAtom)

export const decisionHistoryAtom = HumanityClient.mutation("Approvals.history")

export const DECISIONS_PAGE = 100
