import { type ChecksResult, describeChecksResult } from "@humanity/contracts"
import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { type Claims, createClaims } from "@/lib/claims"
import { registry } from "@/lib/registry"

const claimsByThread = new Map<string, Claims>()

export const checksBarClaims = (sessionId: string): Claims => {
  const claims = claimsByThread.get(sessionId) ?? createClaims()
  claimsByThread.set(sessionId, claims)
  return claims
}

export type ChecksState =
  | { readonly _tag: "running"; readonly suites: ReadonlyArray<string> }
  | { readonly _tag: "done"; readonly results: ReadonlyArray<ChecksResult> }
  | { readonly _tag: "error"; readonly message: string }

const checksAtom = Atom.family((_sessionId: string) =>
  Atom.make<ChecksState | undefined>(undefined).pipe(Atom.keepAlive),
)

export interface LatestRun {
  readonly at: number
  readonly state: Exclude<ChecksState, { readonly _tag: "running" }>
}

const latestRunAtom = Atom.family((_sessionId: string) =>
  Atom.make<LatestRun | undefined>(undefined).pipe(Atom.keepAlive),
)

export const useLatestRun = (sessionId: string): LatestRun | undefined =>
  useAtomValue(latestRunAtom(sessionId))

export const setChecksState = (sessionId: string, state: ChecksState | undefined) => {
  registry.set(checksAtom(sessionId), state)
  if (state !== undefined && state._tag !== "running") {
    registry.set(latestRunAtom(sessionId), { at: Date.now(), state })
  }
}

export const useChecksState = (sessionId: string): ChecksState | undefined =>
  useAtomValue(checksAtom(sessionId))

export const checksRunning = (sessionId: string): boolean =>
  registry.get(checksAtom(sessionId))?._tag === "running"

export const failedResults = (results: ReadonlyArray<ChecksResult>) =>
  results.filter((result) => result.outcome === "failed")

export const resultsTone = (
  results: ReadonlyArray<ChecksResult>,
): "passed" | "failed" | "unsure" =>
  results.some((result) => result.outcome === "failed")
    ? "failed"
    : results.every((result) => result.outcome === "passed")
      ? "passed"
      : "unsure"

export const checksSummary = (state: ChecksState): string => {
  if (state._tag === "running") {
    return state.suites.length === 1
      ? `Running ${state.suites[0]}…`
      : `Running ${state.suites.length} checks…`
  }
  if (state._tag === "error") return state.message
  const { results } = state
  if (results.length === 1) {
    const [only] = results
    if (only?.outcome === "timeout") {
      return `${only.suite} is still running after 30 minutes. It goes on in its terminal.`
    }
    if (only?.outcome === "untracked") {
      return `${only.suite} ran in a terminal whose shell does not report when a command ends, so Humanity cannot tell how it ended.`
    }
    return only === undefined ? "" : `${describeChecksResult(only)}.`
  }
  const failed = failedResults(results).length
  return failed === 0
    ? resultsTone(results) === "passed"
      ? `All ${results.length} checks passed.`
      : "The checks ended, some without saying how."
    : `${failed} of ${results.length} checks failed.`
}
