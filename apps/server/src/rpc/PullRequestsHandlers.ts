import { PullRequestsRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { PullRequestService } from "../services/PullRequestService.ts"

export const PullRequestsHandlers = PullRequestsRpcs.toLayer(
  Effect.gen(function* () {
    const pullRequests = yield* PullRequestService
    return PullRequestsRpcs.of({
      "PullRequests.issues": ({ projectId }) => pullRequests.issues(projectId),
      "PullRequests.writeDescription": ({ sessionId, base }) =>
        pullRequests.writeDescription(sessionId, base),
      "PullRequests.issue": ({ projectId, number }) => pullRequests.issue(projectId, number),
      "PullRequests.home": ({ projectId }) => pullRequests.home(projectId),
      "PullRequests.lookup": ({ link }) => pullRequests.lookup(link),
      "PullRequests.checkLog": ({ sessionId, name }) => pullRequests.checkLog(sessionId, name),
      "PullRequests.publication": ({ sessionId }) => pullRequests.publication(sessionId),
      "PullRequests.push": ({ sessionId, allowSecrets }) =>
        pullRequests.push(sessionId, allowSecrets),
      "PullRequests.compare": ({ sessionId, base }) => pullRequests.compare(sessionId, base),
      "PullRequests.create": ({ sessionId, pullRequest, allowSecrets }) =>
        pullRequests.create(sessionId, pullRequest, allowSecrets),
      "PullRequests.merge": ({ sessionId, merge }) => pullRequests.merge(sessionId, merge),
      "PullRequests.mergeWhenReady": ({ sessionId, merge }) =>
        pullRequests.mergeWhenReady(sessionId, merge),
      "PullRequests.setOpen": ({ sessionId, open }) => pullRequests.setOpen(sessionId, open),
      "PullRequests.files": ({ sessionId }) => pullRequests.files(sessionId),
      "PullRequests.review": ({ sessionId, review }) => pullRequests.review(sessionId, review),
      "PullRequests.reply": ({ sessionId, commentId, body }) =>
        pullRequests.reply(sessionId, commentId, body),
      "PullRequests.setDraft": ({ sessionId, draft }) => pullRequests.setDraft(sessionId, draft),
      "PullRequests.watch": ({ sessionId }) => pullRequests.watch(sessionId),
      "PullRequests.stopWatching": ({ sessionId }) => pullRequests.stopWatching(sessionId),
      "PullRequests.refresh": ({ sessionId }) => pullRequests.refresh(sessionId),
      "PullRequests.syncStatus": ({ sessionId, fetch }) =>
        pullRequests.syncStatus(sessionId, fetch),
      "PullRequests.sync": ({ sessionId, allowSecrets }) =>
        pullRequests.sync(sessionId, allowSecrets),
    })
  }),
)
