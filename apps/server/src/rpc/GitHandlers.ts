import { GitRpcs, isNoProject } from "@humanity/contracts"
import { Effect } from "effect"
import { FileSearchService } from "../services/FileSearchService.ts"
import { GitService } from "../services/GitService.ts"
import { MergeSimulator } from "../services/MergeSimulator.ts"
import { ProjectService } from "../services/ProjectService.ts"

export const GitHandlers = GitRpcs.toLayer(
  Effect.gen(function* () {
    const projects = yield* ProjectService
    const files = yield* FileSearchService
    const git = yield* GitService
    const simulator = yield* MergeSimulator

    return GitRpcs.of({
      "Git.branches": ({ projectId }) =>
        isNoProject(projectId)
          ? Effect.succeed([])
          : Effect.flatMap(projects.get(projectId), (project) =>
              git.listBranches(project.localPath),
            ),
      "Git.searchFiles": ({ projectId, query, recent }) =>
        isNoProject(projectId)
          ? Effect.succeed([])
          : Effect.flatMap(projects.get(projectId), (project) =>
              files.search(project.localPath, query, recent),
            ),
      "Git.simulationCandidates": ({ projectId }) => simulator.candidates(projectId),
      "Git.listSimulations": ({ projectId }) => simulator.list(projectId),
      "Git.runMergeSimulation": (payload) => simulator.run(payload),
      "Git.narrowMergeSimulation": ({ simulationId }) => simulator.narrow(simulationId),
      "Git.cancelMergeSimulation": ({ simulationId }) => simulator.cancel(simulationId),
    })
  }),
)
