import { FilesRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { FilesService } from "../services/FilesService.ts"
import { PullRequestService } from "../services/PullRequestService.ts"

export const FilesHandlers = FilesRpcs.toLayer(
  Effect.gen(function* () {
    const files = yield* FilesService
    const pullRequests = yield* PullRequestService

    const gitState = (sessionId: string, path: string, blame: boolean) =>
      Effect.gen(function* () {
        const state = yield* files.gitState(sessionId, path, blame)
        if (state.blame === null) return state
        const pictures = yield* pullRequests.blamePictures(
          sessionId,
          state.blame.map((range) => ({ email: range.authorEmail, sha: range.sha })),
        )
        return {
          ...state,
          blame: state.blame.map((range) => ({
            ...range,
            avatarUrl: pictures.get(range.sha) ?? null,
          })),
        }
      })
    return FilesRpcs.of({
      "Files.changes": ({ sessionId }) => files.changes(sessionId),
      "Files.list": ({ sessionId }) => files.list(sessionId),
      "Files.read": ({ sessionId, path }) => files.read(sessionId, path),
      "Files.versions": ({ sessionId, paths }) => files.versions(sessionId, paths),
      "Files.write": ({ sessionId, ...request }) => files.write(sessionId, request),
      "Files.search": ({ sessionId, options }) => files.search(sessionId, options),
      "Files.symbols": ({ sessionId, query }) => files.symbols(sessionId, query),
      "Files.gitState": ({ sessionId, path, blame }) => gitState(sessionId, path, blame),
      "Files.create": ({ sessionId, path, kind }) => files.create(sessionId, path, kind),
      "Files.rename": ({ sessionId, from, to }) => files.rename(sessionId, from, to),
      "Files.delete": ({ sessionId, paths }) => files.remove(sessionId, paths),
      "Files.replace": ({ sessionId, options, replacement, paths }) =>
        files.replace(sessionId, options, replacement, paths),
      "Files.discard": ({ sessionId, ...request }) => files.discard(sessionId, request),
    })
  }),
)
