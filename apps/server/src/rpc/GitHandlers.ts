import { GitRpcs, isNoProject } from "@humanity/contracts"
import { Effect } from "effect"
import { FileSearchService } from "../services/FileSearchService.ts"
import { GitService } from "../services/GitService.ts"
import { MergeChecker } from "../services/MergeChecker.ts"
import { ProjectService } from "../services/ProjectService.ts"

export const GitHandlers = GitRpcs.toLayer(
  Effect.gen(function* () {
    const projects = yield* ProjectService
    const files = yield* FileSearchService
    const git = yield* GitService
    const merges = yield* MergeChecker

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
      "Git.mergeCandidates": ({ projectId }) => merges.candidates(projectId),
      "Git.checkMerge": (payload) => merges.check(payload),
    })
  }),
)
