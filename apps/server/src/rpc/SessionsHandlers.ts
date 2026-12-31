import { SessionsRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { PullRequestService } from "../services/PullRequestService.ts"
import { SessionEvents } from "../services/SessionEvents.ts"
import { SessionService } from "../services/SessionService.ts"
import { ThreadTelemetry } from "../services/ThreadTelemetry.ts"

export const SessionsHandlers = SessionsRpcs.toLayer(
  Effect.gen(function* () {
    const sessions = yield* SessionService
    const events = yield* SessionEvents
    const pullRequests = yield* PullRequestService
    const telemetry = yield* ThreadTelemetry
    return SessionsRpcs.of({
      "Sessions.goal": ({ sessionId, command }) => sessions.goal(sessionId, command),
      "Sessions.sideChat": ({ sessionId, question }) => sessions.sideChat(sessionId, question),
      "Sessions.accountLimits": ({ refresh }) => sessions.accountLimits(refresh),
      "Sessions.watchAll": () => sessions.watchAll,
      "Sessions.watchTelemetry": () => telemetry.watch,
      "Sessions.get": ({ sessionId }) => sessions.get(sessionId),
      "Sessions.create": (payload) => sessions.create(payload),
      "Sessions.setupWorktree": ({ sessionId }) => sessions.setupWorktree(sessionId),
      "Sessions.setAutonomy": ({ sessionId, autonomy }) =>
        sessions.setAutonomy(sessionId, autonomy),
      "Sessions.setModel": ({ sessionId, model }) => sessions.setModel(sessionId, model),
      "Sessions.switchProvider": ({ sessionId, provider, model, accountId }) =>
        sessions.switchProvider(sessionId, provider, model, accountId),
      "Sessions.setEffort": ({ sessionId, effort }) => sessions.setEffort(sessionId, effort),
      "Sessions.setPinned": ({ sessionId, pinned }) => sessions.setPinned(sessionId, pinned),
      "Sessions.sidebarGroups": () => sessions.sidebarGroups,
      "Sessions.addSidebarGroup": ({ name, parentId }) => sessions.addSidebarGroup(name, parentId),
      "Sessions.renameSidebarGroup": ({ groupId, name }) =>
        sessions.renameSidebarGroup(groupId, name),
      "Sessions.removeSidebarGroup": ({ groupId }) => sessions.removeSidebarGroup(groupId),
      "Sessions.setSidebarGroup": ({ sessionId, groupId }) =>
        sessions.setSidebarGroup(sessionId, groupId),
      "Sessions.setArchived": ({ sessionId, archived }) =>
        sessions.setArchived(sessionId, archived),
      "Sessions.rename": ({ sessionId, title }) => sessions.rename(sessionId, title),
      "Sessions.setUnread": ({ sessionId, unread }) => sessions.setUnread(sessionId, unread),
      "Sessions.notes": ({ sessionId }) => sessions.notes(sessionId),
      "Sessions.setNotes": ({ sessionId, text }) => sessions.setNotes(sessionId, text),
      "Sessions.timeSpent": ({ sessionId }) => sessions.timeSpent(sessionId),
      "Sessions.sendMessage": ({
        commandId,
        sessionId,
        text,
        attachments,
        mentions,
        steer,
        stopFirst,
        sendAt,
      }) =>
        sessions.submitMessage(sessionId, text, attachments ?? [], mentions ?? [], {
          commandId,
          steer: steer === true,
          stopFirst: stopFirst === true,
          ...(sendAt === undefined ? {} : { sendAt }),
        }),
      "Sessions.attachment": ({ sessionId, attachmentId }) =>
        sessions.attachment(sessionId, attachmentId),
      "Sessions.interrupt": ({ sessionId }) => sessions.interrupt(sessionId),
      "Sessions.stopTask": ({ sessionId, taskId }) => sessions.stopTask(sessionId, taskId),
      "Sessions.dismissAgentComments": ({ sessionId, ids }) =>
        sessions.dismissAgentComments(sessionId, ids),
      "Sessions.refreshUsage": ({ sessionId }) => sessions.refreshUsage(sessionId),
      "Sessions.otherAccountsUsage": ({ sessionId, refresh }) =>
        sessions.otherAccountsUsage(sessionId, refresh),
      "Sessions.end": ({ sessionId, removeWorktree }) =>
        sessions.end(sessionId, { removeWorktree }),
      "Sessions.handToCli": ({ sessionId }) => sessions.handToCli(sessionId),
      "Sessions.syncFromCli": ({ sessionId }) => sessions.syncFromCli(sessionId),
      "Sessions.takeBackFromCli": ({ sessionId }) => sessions.takeBackFromCli(sessionId),
      "Sessions.delete": ({ sessionId, removeWorktree }) =>
        sessions.remove(sessionId, { removeWorktree }),
      "Sessions.diff": ({ sessionId, ...options }) => pullRequests.diff(sessionId, options),
      "Sessions.searchFiles": ({ sessionId, query, recent }) =>
        sessions.searchFiles(sessionId, query, recent),
      "Sessions.commits": ({ sessionId }) => pullRequests.commits(sessionId),
      "Sessions.budget": ({ sessionId }) => sessions.budget(sessionId),
      "Sessions.commitDiff": ({ sessionId, sha }) => sessions.commitDiff(sessionId, sha),
      "Sessions.commit": ({ sessionId, message, paths, allowSecrets }) =>
        sessions.commit(sessionId, message, paths, allowSecrets),
      "Sessions.latestReply": ({ sessionId }) => sessions.latestReply(sessionId),
      "Sessions.earlierMessages": ({ sessionId, before }) =>
        sessions.earlierMessages(sessionId, before),

      "Sessions.unqueue": ({ sessionId, queuedId }) => sessions.unqueue(sessionId, queuedId),
      "Sessions.editQueued": ({ sessionId, queuedId, original, text }) =>
        sessions.editQueued(sessionId, queuedId, original, text),
      "Sessions.reorderQueue": ({ sessionId, queuedIds }) =>
        sessions.reorderQueue(sessionId, queuedIds),
      "Sessions.startFresh": ({ sessionId }) => sessions.startFresh(sessionId),
      "Sessions.writeCommitMessage": ({ sessionId, paths }) =>
        sessions.writeCommitMessage(sessionId, paths),
      "Sessions.sendQueuedNow": ({ sessionId, queuedId }) =>
        sessions.sendQueuedNow(sessionId, queuedId),
      "Sessions.rewindPreview": ({ sessionId, messageId }) =>
        sessions.rewindPreview(sessionId, messageId),
      "Sessions.rewind": ({ sessionId, messageId, files, conversation }) =>
        sessions.rewind(sessionId, messageId, { files, conversation }),
      "Sessions.undoRewind": ({ sessionId, messageId }) =>
        sessions.undoRewind(sessionId, messageId),
      "Sessions.fork": ({ sessionId, messageId }) => sessions.fork(sessionId, messageId),
      "Sessions.search": (payload) => sessions.search(payload),
      "Sessions.handoffPreview": ({ sessionId }) => sessions.handoffPreview(sessionId),
      "Sessions.changeRequirement": ({ sessionId, change }) =>
        sessions.changeRequirement(sessionId, change),
      "Sessions.proofOfWork": ({ sessionId }) => sessions.proofOfWork(sessionId),
      "Sessions.runChecks": ({ sessionId, suite }) => sessions.runChecks(sessionId, suite),
      "Sessions.trimHandoff": ({ sessionId, excluded }) =>
        sessions.trimHandoff(sessionId, excluded),
      "Sessions.createGroup": (payload) => sessions.createGroup(payload),
      "Sessions.compareGroup": ({ groupId }) => sessions.compareGroup(groupId),
      "Sessions.verifyArena": ({ groupId, sessionId }) => sessions.verifyArena(groupId, sessionId),
      "Sessions.keepArenaRun": (payload) => sessions.keepArenaRun(payload),
      "Sessions.previewArenaApply": ({ groupId, sessionId }) =>
        sessions.previewArenaApply(groupId, sessionId),
      "Sessions.applyArenaRun": (payload) => sessions.applyArenaRun(payload),
      "Sessions.combineArenaRuns": (payload) => sessions.combineArenaRuns(payload),
      "Sessions.usageReport": (payload) => sessions.usageReport(payload),
      "Sessions.toolOutput": ({ sessionId, toolUseId }) => events.toolOutput(sessionId, toolUseId),
      "Sessions.subscribe": ({ sessionId }) => sessions.subscribe(sessionId),
    })
  }),
)
