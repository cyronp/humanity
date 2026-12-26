import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import type { DiffScope, SessionId, TurnChanges } from "@humanity/contracts"
import { AsyncResult, Atom } from "effect/reactivity"
import { useEffect, useEffectEvent, useState } from "react"
import { registry } from "@/lib/registry"
import { scopeDiffAtom, sessionDiffAtom } from "../atoms.ts"
import { requestGitView } from "./gitViewRequest.ts"

export type TurnsByMessage = Readonly<Record<string, TurnChanges>>

export type ScopeChoice = "uncommitted" | "branch" | "last-turn" | { readonly turn: string }

const choiceAtom = Atom.family((_sessionId: string) =>
  Atom.make<ScopeChoice | undefined>(undefined).pipe(Atom.keepAlive),
)

export const chooseScope = (sessionId: string, choice: ScopeChoice | undefined): void =>
  registry.set(choiceAtom(sessionId), choice)

export const showTurnChanges = (sessionId: string, messageId: string): void => {
  requestGitView(sessionId, "changes")
  chooseScope(sessionId, { turn: messageId })
}

export const latestTurn = (turns: TurnsByMessage): TurnChanges | undefined =>
  Object.values(turns).at(-1)

export const turnOf = (scope: DiffScope): string | undefined =>
  typeof scope === "string" ? undefined : scope.turn

export const scopeKey = (scope: DiffScope): string =>
  typeof scope === "string" ? scope : `turn:${scope.turn}`

export const chosenScope = (
  choice: ScopeChoice | undefined,
  turns: TurnsByMessage,
): DiffScope | undefined => {
  if (choice === undefined || choice === "uncommitted" || choice === "branch") return choice
  const turn = choice === "last-turn" ? latestTurn(turns)?.messageId : choice.turn
  return turn === undefined || turns[turn] === undefined ? undefined : { turn }
}

const NOTHING_ASKED = Atom.make(AsyncResult.initial<never, never>())

export const useDiffScope = ({
  sessionId,
  turns,
  activity,
  enabled,
}: {
  readonly sessionId: SessionId
  readonly turns: TurnsByMessage
  readonly activity: number
  readonly enabled: boolean
}): DiffScope | undefined => {
  const chosen = chosenScope(useAtomValue(choiceAtom(sessionId)), turns)
  const uncommitted = useAtomValue(sessionDiffAtom(sessionId))
  const [stayed, setStayed] = useState(false)
  const clean = AsyncResult.isSuccess(uncommitted) && uncommitted.value.files.length === 0
  const asks = enabled && chosen === undefined && (clean || stayed)
  const branchAtom = scopeDiffAtom(sessionId, "branch")
  const branch = useAtomValue(asks ? branchAtom : NOTHING_ASKED)
  const refreshBranch = useAtomRefresh(branchAtom)
  const refresh = useEffectEvent(() => {
    if (!AsyncResult.isInitial(branch)) refreshBranch()
  })
  useEffect(() => {
    if (asks) refresh()
  }, [asks, activity])

  if (chosen !== undefined) return chosen
  if (!asks || AsyncResult.isFailure(branch)) return "uncommitted"
  if (!AsyncResult.isSuccess(branch)) return undefined
  if (branch.value.files.length === 0) return "uncommitted"
  if (!stayed) setStayed(true)
  return "branch"
}
