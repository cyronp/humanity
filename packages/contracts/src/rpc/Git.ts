import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Branch, FileEntry } from "../domain/Git.ts"
import { MergeSimulation, MergeSimulationCandidate } from "../domain/MergeSimulation.ts"
import { ProjectId } from "../domain/Project.ts"
import {
  GitCommandFailed,
  GitNotARepository,
  GitNotInstalled,
  MergeSimulationUnavailable,
  ProjectNotFound,
} from "../Errors.ts"

const GitFailure = [ProjectNotFound, GitNotARepository, GitNotInstalled, GitCommandFailed] as const
const SimulationFailure = [...GitFailure, MergeSimulationUnavailable] as const

export const GitRpcs = RpcGroup.make(
  Rpc.make("Git.branches", {
    payload: { projectId: ProjectId },
    success: Schema.Array(Branch),
    error: Schema.Union(GitFailure),
  }),
  Rpc.make("Git.searchFiles", {
    payload: {
      projectId: ProjectId,
      query: Schema.String,
      recent: Schema.optional(Schema.Array(Schema.String)),
    },
    success: Schema.Array(FileEntry),
    error: Schema.Union(GitFailure),
  }),
  Rpc.make("Git.simulationCandidates", {
    payload: { projectId: ProjectId },
    success: Schema.Array(MergeSimulationCandidate),
    error: Schema.Union(GitFailure),
  }),
  Rpc.make("Git.listSimulations", {
    payload: { projectId: ProjectId },
    success: Schema.Array(MergeSimulation),
    error: Schema.Union(GitFailure),
  }),
  Rpc.make("Git.runMergeSimulation", {
    payload: {
      projectId: ProjectId,
      targetBranch: Schema.String,
      branches: Schema.Array(Schema.String),
      runChecks: Schema.Boolean,
      checkBaseline: Schema.optional(Schema.Boolean),
    },
    success: MergeSimulation,
    error: Schema.Union(SimulationFailure),
  }),
  Rpc.make("Git.narrowMergeSimulation", {
    payload: { simulationId: Schema.String },
    success: MergeSimulation,
    error: Schema.Union(SimulationFailure),
  }),
  Rpc.make("Git.cancelMergeSimulation", {
    payload: { simulationId: Schema.String },
    success: MergeSimulation,
    error: Schema.Union(SimulationFailure),
  }),
)
