import { useAtomValue } from "@effect/atom-react"
import type { ProjectId } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"
import { HumanityClient } from "@/lib/rpc"

export interface MergeSimulatorOpenState {
  readonly open: boolean
  readonly projectId?: ProjectId | undefined
  readonly targetBranch?: string | undefined
  readonly branches?: ReadonlyArray<string> | undefined
}

const simulatorStateAtom = Atom.make<MergeSimulatorOpenState>({ open: false }).pipe(Atom.keepAlive)

export const openMergeSimulator = (initial?: Omit<MergeSimulatorOpenState, "open">): void => {
  registry.set(simulatorStateAtom, { open: true, ...initial })
}

export const closeMergeSimulator = (): void => {
  registry.set(simulatorStateAtom, { open: false })
}

export const useMergeSimulatorState = (): MergeSimulatorOpenState =>
  useAtomValue(simulatorStateAtom)

export const simulationCandidatesAtom = HumanityClient.mutation("Git.simulationCandidates")
export const listSimulationsAtom = HumanityClient.mutation("Git.listSimulations")
export const runMergeSimulationAtom = HumanityClient.mutation("Git.runMergeSimulation")
export const narrowMergeSimulationAtom = HumanityClient.mutation("Git.narrowMergeSimulation")
export const cancelMergeSimulationAtom = HumanityClient.mutation("Git.cancelMergeSimulation")
