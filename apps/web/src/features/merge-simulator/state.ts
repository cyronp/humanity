import { HumanityClient } from "@/lib/rpc"

export const simulationCandidatesAtom = HumanityClient.mutation("Git.simulationCandidates")
export const listSimulationsAtom = HumanityClient.mutation("Git.listSimulations")
export const runMergeSimulationAtom = HumanityClient.mutation("Git.runMergeSimulation")
export const narrowMergeSimulationAtom = HumanityClient.mutation("Git.narrowMergeSimulation")
export const cancelMergeSimulationAtom = HumanityClient.mutation("Git.cancelMergeSimulation")
