import { batchSessionEvents, type SessionFrame, sessionFrame } from "./batchEvents.ts"
import { type DiffScope, SessionId } from "@humanity/contracts"
import { Effect, Schedule, Stream } from "effect"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import { HumanityClient, keys } from "@/lib/rpc"
import { pageVisible, whileVisible } from "@/lib/visibility"
import { type SessionView } from "./state.ts"

export const allSessionsAtom = HumanityClient.runtime
  .atom(() =>
    Stream.unwrap(
      HumanityClient.use((client) => Effect.succeed(client("Sessions.watchAll", undefined))),
    ).pipe(Stream.retry(Schedule.spaced("1 second"))),
  )
  .pipe(Atom.keepAlive)

export const THREAD_IDLE_TTL = "5 minutes"

const sessionFrameAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.runtime
    .atom(
      Stream.unwrap(
        HumanityClient.use((client) => Effect.succeed(client("Sessions.subscribe", { sessionId }))),
      ).pipe(
        Stream.retry(Schedule.spaced("1 second")),
        batchSessionEvents,
        Stream.scan((): SessionFrame | undefined => undefined, sessionFrame),
      ),
    )
    .pipe(Atom.setIdleTTL(THREAD_IDLE_TTL)),
)

export interface SessionDraft {
  readonly draft: string
  readonly thinkingDraft: string
}

const EMPTY_DRAFT: SessionDraft = { draft: "", thinkingDraft: "" }

/** Live streaming draft/thinking text for a thread, isolated from the rest of SessionView. */
export const sessionDraftAtom = Atom.family((sessionId: SessionId) => {
  let prev: SessionDraft = EMPTY_DRAFT
  return Atom.map(sessionFrameAtom(sessionId), (result): SessionDraft => {
    if (!AsyncResult.isSuccess(result) || result.value === undefined) {
      prev = EMPTY_DRAFT
      return EMPTY_DRAFT
    }
    const { draft, thinkingDraft } = result.value.live
    if (prev.draft === draft && prev.thinkingDraft === thinkingDraft) return prev
    prev = draft === "" && thinkingDraft === "" ? EMPTY_DRAFT : { draft, thinkingDraft }
    return prev
  }).pipe(Atom.setIdleTTL(THREAD_IDLE_TTL))
})

const outputByKey = Atom.family((key: string) => {
  const [id, toolUseId] = JSON.parse(key) as [string, string | null]
  return HumanityClient.runtime.atom(
    Stream.unwrap(
      HumanityClient.use((client) =>
        Effect.succeed(
          client("Sessions.toolOutput", {
            sessionId: SessionId.make(id),
            ...(toolUseId === null ? {} : { toolUseId }),
          }),
        ),
      ),
    ).pipe(
      Stream.scan(
        (): ReadonlyMap<string, string> => new Map(),
        (previous, frame) => {
          const next = new Map(previous)
          for (const delta of frame) {
            next.set(
              delta.toolUseId,
              ((next.get(delta.toolUseId) ?? "") + delta.text).slice(-200000),
            )
          }
          return next
        },
      ),
      Stream.retry(Schedule.spaced("1 second")),
    ),
  )
})
export const liveToolsAtom = (sessionId: SessionId, toolUseId?: string) =>
  outputByKey(JSON.stringify([sessionId, toolUseId]))
export const sessionStableViewAtom = Atom.family((sessionId: SessionId) => {
  let previous: AsyncResult.AsyncResult<SessionView | undefined, unknown> | undefined
  return Atom.map(sessionFrameAtom(sessionId), (result) => {
    if (!AsyncResult.isSuccess(result)) return AsyncResult.map(result, (frame) => frame?.stable)
    const stable = result.value?.stable
    if (previous && AsyncResult.isSuccess(previous) && previous.value === stable) return previous
    previous = AsyncResult.success(stable)
    return previous
  }).pipe(Atom.setIdleTTL(THREAD_IDLE_TTL))
})

export const earlierMessagesAtom = HumanityClient.mutation("Sessions.earlierMessages")

export const createSessionAtom = HumanityClient.mutation("Sessions.create")
export const sendMessageAtom = HumanityClient.mutation("Sessions.sendMessage")
export const editQueuedAtom = HumanityClient.mutation("Sessions.editQueued")
export const unqueueAtom = HumanityClient.mutation("Sessions.unqueue")
export const sendQueuedNowAtom = HumanityClient.mutation("Sessions.sendQueuedNow")
export const reorderQueueAtom = HumanityClient.mutation("Sessions.reorderQueue")
export const setupWorktreeAtom = HumanityClient.mutation("Sessions.setupWorktree")
export const setAutonomyAtom = HumanityClient.mutation("Sessions.setAutonomy")
export const setModelAtom = HumanityClient.mutation("Sessions.setModel")
export const switchProviderAtom = HumanityClient.mutation("Sessions.switchProvider")
export const startFreshAtom = HumanityClient.mutation("Sessions.startFresh")
export const setEffortAtom = HumanityClient.mutation("Sessions.setEffort")

export const attachmentAtom = Atom.family((key: string) => {
  const [sessionId = "", attachmentId = ""] = key.split("/")
  return HumanityClient.query("Sessions.attachment", {
    sessionId: SessionId.make(sessionId),
    attachmentId,
  })
})
export const fetchAttachmentAtom = HumanityClient.mutation("Sessions.attachment")
export const interruptAtom = HumanityClient.mutation("Sessions.interrupt")
export const stopTaskAtom = HumanityClient.mutation("Sessions.stopTask")
export const dismissAgentCommentsAtom = HumanityClient.mutation("Sessions.dismissAgentComments")
export const rewindPreviewAtom = HumanityClient.mutation("Sessions.rewindPreview")

export const rewindAtom = HumanityClient.mutation("Sessions.rewind")
export const undoRewindAtom = HumanityClient.mutation("Sessions.undoRewind")
export const forkAtom = HumanityClient.mutation("Sessions.fork")
export const searchMessagesAtom = HumanityClient.mutation("Sessions.search")
export const handoffPreviewAtom = HumanityClient.mutation("Sessions.handoffPreview")
export const trimHandoffAtom = HumanityClient.mutation("Sessions.trimHandoff")
export const runChecksAtom = HumanityClient.mutation("Sessions.runChecks")
export const proofOfWorkAtom = HumanityClient.mutation("Sessions.proofOfWork")
export const changeRequirementAtom = HumanityClient.mutation("Sessions.changeRequirement")
export const goalAtom = HumanityClient.mutation("Sessions.goal")
export const sideChatAtom = HumanityClient.mutation("Sessions.sideChat")
export const accountLimitsAtom = HumanityClient.mutation("Sessions.accountLimits")
export const usageReportAtom = HumanityClient.mutation("Sessions.usageReport")
export const createGroupAtom = HumanityClient.mutation("Sessions.createGroup")
export const compareGroupAtom = HumanityClient.mutation("Sessions.compareGroup")
export const verifyArenaAtom = HumanityClient.mutation("Sessions.verifyArena")
export const keepArenaRunAtom = HumanityClient.mutation("Sessions.keepArenaRun")
export const previewArenaApplyAtom = HumanityClient.mutation("Sessions.previewArenaApply")
export const applyArenaRunAtom = HumanityClient.mutation("Sessions.applyArenaRun")
export const combineArenaRunsAtom = HumanityClient.mutation("Sessions.combineArenaRuns")
export const refreshUsageAtom = HumanityClient.mutation("Sessions.refreshUsage")
export const otherAccountsUsageAtom = HumanityClient.mutation("Sessions.otherAccountsUsage")
export const endSessionAtom = HumanityClient.mutation("Sessions.end")
export const deleteSessionAtom = HumanityClient.mutation("Sessions.delete")

export const decideChangeAtom = HumanityClient.mutation("Approvals.decideChange")
export const decideConfirmationAtom = HumanityClient.mutation("Approvals.decideConfirmation")

export const searchSessionFilesAtom = HumanityClient.mutation("Sessions.searchFiles")
export const searchSymbolsAtom = HumanityClient.mutation("Files.symbols")

export const sessionDiffAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.query(
    "Sessions.diff",
    { sessionId },
    { reactivityKeys: [keys.sessionDiff(sessionId)] },
  ).pipe(Atom.setIdleTTL(THREAD_IDLE_TTL)),
)

interface DiffView {
  readonly sessionId: SessionId
  readonly scope: DiffScope
  readonly ignoreWhitespace: boolean
  readonly context: number | null
}

const diffViewFamily = Atom.family((key: string) => {
  const { sessionId, scope, ignoreWhitespace, context } = JSON.parse(key) as DiffView
  return HumanityClient.query(
    "Sessions.diff",
    { sessionId, scope, ignoreWhitespace, ...(context === null ? {} : { context }) },
    { reactivityKeys: [keys.sessionDiff(sessionId)] },
  ).pipe(Atom.setIdleTTL(THREAD_IDLE_TTL))
})

export const diffViewAtom = ({ sessionId, scope, ignoreWhitespace, context }: DiffView) =>
  scope === "uncommitted" && !ignoreWhitespace && context === null
    ? sessionDiffAtom(sessionId)
    : diffViewFamily(JSON.stringify({ sessionId, scope, ignoreWhitespace, context }))

export const scopeDiffAtom = (sessionId: SessionId, scope: DiffScope) =>
  diffViewAtom({ sessionId, scope, ignoreWhitespace: false, context: null })

export const commitDiffAtom = HumanityClient.mutation("Sessions.commitDiff")

export const sessionCommitsAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.query(
    "Sessions.commits",
    { sessionId },
    { reactivityKeys: [keys.sessionCommits(sessionId)] },
  ),
)

export const budgetAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.query(
    "Sessions.budget",
    { sessionId },
    { reactivityKeys: [keys.projects, keys.budget(sessionId)] },
  ),
)

export const comparisonKey = (sessionId: SessionId, base: string): string => `${sessionId}\n${base}`

export const comparisonAtom = Atom.family((key: string) => {
  const [id = "", base = ""] = key.split("\n")
  const sessionId = SessionId.make(id)
  return HumanityClient.query(
    "PullRequests.compare",
    { sessionId, base },
    { reactivityKeys: [keys.sessionCommits(sessionId), keys.publication(sessionId)] },
  )
})

export const commitAtom = HumanityClient.mutation("Sessions.commit")
export const writeCommitMessageAtom = HumanityClient.mutation("Sessions.writeCommitMessage")
export const writingPreferencesAtom = HumanityClient.query("Preferences.getWriting", undefined, {
  reactivityKeys: [keys.preferences],
})
export const setWritingPreferencesAtom = HumanityClient.mutation("Preferences.setWriting")
export const useWritingEnabled = (): boolean => {
  const result = useAtomValue(writingPreferencesAtom)
  return AsyncResult.isSuccess(result) && result.value.enabled
}
export const writeDescriptionAtom = HumanityClient.mutation("PullRequests.writeDescription")

export const publicationAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.query(
    "PullRequests.publication",
    { sessionId },
    { reactivityKeys: [keys.publication(sessionId)] },
  ),
)

export const feedKey = (sessionId: SessionId, branch: string | null): string =>
  `${sessionId}\n${branch ?? ""}`

export const pullRequestFeedAtom = Atom.family((key: string) => {
  const sessionId = SessionId.make(key.split("\n")[0] ?? "")
  return HumanityClient.runtime.atom(
    whileVisible(
      pageVisible,
      Stream.unwrap(
        HumanityClient.use((client) => Effect.succeed(client("PullRequests.watch", { sessionId }))),
      ).pipe(Stream.retry(Schedule.spaced("5 seconds"))),
    ),
  )
})

export const refreshPullRequestAtom = HumanityClient.mutation("PullRequests.refresh")

export const syncStatusAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.query(
    "PullRequests.syncStatus",
    { sessionId, fetch: false },
    { reactivityKeys: [keys.sync(sessionId), keys.publication(sessionId)] },
  ),
)

export const fetchOriginAtom = HumanityClient.mutation("PullRequests.syncStatus")

export const syncAtom = HumanityClient.mutation("PullRequests.sync")

export const pushAtom = HumanityClient.mutation("PullRequests.push")
export const createPullRequestAtom = HumanityClient.mutation("PullRequests.create")
export const mergePullRequestAtom = HumanityClient.mutation("PullRequests.merge")
export const mergeWhenReadyAtom = HumanityClient.mutation("PullRequests.mergeWhenReady")
export const pullRequestFilesAtom = HumanityClient.mutation("PullRequests.files")
export const issuesAtom = HumanityClient.mutation("PullRequests.issues")
export const issueAtom = HumanityClient.mutation("PullRequests.issue")
export const checkLogAtom = HumanityClient.mutation("PullRequests.checkLog")
export const reviewPullRequestAtom = HumanityClient.mutation("PullRequests.review")
export const replyPullRequestAtom = HumanityClient.mutation("PullRequests.reply")
export const setPullRequestOpenAtom = HumanityClient.mutation("PullRequests.setOpen")
export const setPullRequestDraftAtom = HumanityClient.mutation("PullRequests.setDraft")

export const setPinnedAtom = HumanityClient.mutation("Sessions.setPinned")
export const setArchivedAtom = HumanityClient.mutation("Sessions.setArchived")
export const renameSessionAtom = HumanityClient.mutation("Sessions.rename")
export const handToCliAtom = HumanityClient.mutation("Sessions.handToCli")
export const syncFromCliAtom = HumanityClient.mutation("Sessions.syncFromCli")
export const takeBackFromCliAtom = HumanityClient.mutation("Sessions.takeBackFromCli")
export const setUnreadAtom = HumanityClient.mutation("Sessions.setUnread")
export const sessionNotesAtom = HumanityClient.mutation("Sessions.notes")
export const setSessionNotesAtom = HumanityClient.mutation("Sessions.setNotes")
export const timeSpentAtom = HumanityClient.mutation("Sessions.timeSpent")
