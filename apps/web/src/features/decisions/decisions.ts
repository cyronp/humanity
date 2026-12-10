import { useAtomValue } from "@effect/atom-react"
import type { ProjectId, SessionId } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"
import { HumanityClient } from "@/lib/rpc"

export interface DecisionsScope {
  readonly projectId?: ProjectId | undefined
  readonly sessionId?: SessionId | undefined
}

const openAtom = Atom.make<DecisionsScope | undefined>(undefined).pipe(Atom.keepAlive)

export const openDecisions = (scope: DecisionsScope = {}): void => registry.set(openAtom, scope)

export const closeDecisions = (): void => registry.set(openAtom, undefined)

export const useDecisionsScope = (): DecisionsScope | undefined => useAtomValue(openAtom)

export const decisionHistoryAtom = HumanityClient.mutation("Approvals.history")

export const DECISIONS_PAGE = 100
