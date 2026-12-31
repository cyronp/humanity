import type {
  CompareRun,
  CompareRunRequest,
  GroupComparison,
  ReasoningEffort,
} from "@humanity/contracts"
import { countChanges } from "@humanity/diff"
import type { ModelChoice } from "@/features/providers/models"
import { useAtom, useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"
import { glideIntoView } from "@/lib/motion"

export const compareRuns = (
  main: ModelChoice,
  extra: ReadonlyArray<ModelChoice>,
  effort: ReasoningEffort | null,
): ReadonlyArray<CompareRunRequest> =>
  [main, ...extra].map((choice) => ({
    provider: choice.provider,
    ...(choice.model === null ? {} : { model: choice.model }),
    ...(effort === null ? {} : { effort }),
    ...(choice.accountId === undefined ? {} : { accountId: choice.accountId }),
  }))

export interface RunChanges {
  readonly files: number
  readonly added: number
  readonly removed: number
}

export const runChanges = (run: CompareRun): RunChanges | undefined => {
  if (run.diff === null) return undefined
  let added = 0
  let removed = 0
  for (const file of run.diff.files) {
    const counted = countChanges(file.hunks)
    added += counted.added
    removed += counted.removed
  }
  return { files: run.diff.files.length, added, removed }
}

/** What is open while you go from one run to the next, kept for each prompt. */
interface CompareView {
  readonly file?: string | undefined
  readonly unfolded?: boolean | undefined
}

const compareViewAtom = Atom.family((_groupId: string) =>
  Atom.make<CompareView>({}).pipe(Atom.keepAlive),
)

export const useCompareView = (groupId: string) => {
  const [view, setView] = useAtom(compareViewAtom(groupId))
  return { view, change: (next: CompareView) => setView({ ...view, ...next }) }
}

const comparisonAtom = Atom.family((_groupId: string) =>
  Atom.make<GroupComparison | undefined>(undefined).pipe(Atom.keepAlive),
)

export const useComparison = (groupId: string): GroupComparison | undefined =>
  useAtomValue(comparisonAtom(groupId))

export const storeComparison = (comparison: GroupComparison): void =>
  registry.set(comparisonAtom(comparison.groupId), comparison)

export const compareCardId = (sessionId: string): string => `compare-runs-${sessionId}`

export const showCompare = (groupId: string, sessionId: string): void => {
  registry.set(compareViewAtom(groupId), {
    ...registry.get(compareViewAtom(groupId)),
    unfolded: true,
  })
  const card = document.getElementById(compareCardId(sessionId))
  if (card !== null) glideIntoView(card, "center")
}

/** Where the card was on the screen when another run was picked, so that it stays there. */
interface Flip {
  readonly to: string
  readonly top: number
}

const flipAtom = Atom.make<Flip | undefined>(undefined).pipe(Atom.keepAlive)

export const flipTo = (flip: Flip | undefined): void => registry.set(flipAtom, flip)

export const flippedTo = (sessionId: string): Flip | undefined => {
  const flip = registry.get(flipAtom)
  return flip?.to === sessionId ? flip : undefined
}
