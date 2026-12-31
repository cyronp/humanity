import {
  type AgentProvider,
  type ArenaCombinePick,
  type AttachmentRejected,
  type AttachmentUpload,
  type Autonomy,
  type ChatMessage,
  type CheckRevision,
  checkSuitesOf,
  COMPARE_RUNS,
  type CompareRunRequest,
  CompareUnavailable,
  effectiveSettingsOf,
  type GitBranchExists,
  type GitInvalidBranchName,
  type GitRefNotFound,
  type GroupComparison,
  isNoProject,
  type ProjectNotFound,
  promptTitle,
  PROVIDER_NAMES,
  type ReasoningEffort,
  type Session,
  type SessionNotFound,
  type WorkingTreeDiff,
} from "@humanity/contracts"
import { Effect, type Scope } from "effect"
import { randomUUID } from "node:crypto"
import type { makeArena } from "../checks/arena.ts"
import { checkRevision } from "../checks/revision.ts"
import type { SessionRepo } from "../db/SessionRepo.ts"
import type { UsageRepo } from "../db/UsageRepo.ts"
import type { GitError, GitService } from "./GitService.ts"
import type { OutcomeService } from "./OutcomeService.ts"
import type { ProjectService } from "./ProjectService.ts"
import type { SessionEvents } from "./SessionEvents.ts"

type CreateArenaSession = (options: {
  readonly projectId: string
  readonly title?: string | undefined
  readonly prompt?: string | undefined
  readonly attachments?: ReadonlyArray<AttachmentUpload> | undefined
  readonly mentions?: ReadonlyArray<string> | undefined
  readonly excludedMemories?: ReadonlyArray<string> | undefined
  readonly provider?: AgentProvider | undefined
  readonly model?: string | undefined
  readonly effort?: ReasoningEffort | undefined
  readonly autonomy?: Autonomy | undefined
  readonly worktreeBase?: string | undefined
  readonly groupId?: string | undefined
  readonly accountId?: string | undefined
}) => Effect.Effect<
  Session,
  | ProjectNotFound
  | GitError
  | GitBranchExists
  | GitInvalidBranchName
  | GitRefNotFound
  | AttachmentRejected
>

const runLabel = (run: CompareRunRequest) =>
  [run.model ?? PROVIDER_NAMES[run.provider], run.effort].filter(Boolean).join(" ")

const agentText = (message: ChatMessage | undefined): string | null => {
  if (message?.content._tag !== "assistant") return null
  const text = message.content.blocks
    .flatMap((block) => (block._tag === "text" ? [block.text] : []))
    .join("\n")
    .trim()
  if (text === "") return null
  return text.length > 2_000 ? `${text.slice(0, 2_000)}…` : text
}

const DIFFS_KEPT = 16

export const makeSessionArena = (deps: {
  readonly repo: SessionRepo["Service"]
  readonly projects: ProjectService["Service"]
  readonly git: GitService["Service"]
  readonly arena: Effect.Success<typeof makeArena>
  readonly events: SessionEvents["Service"]
  readonly usageRepo: UsageRepo["Service"]
  readonly outcomes: OutcomeService["Service"]
  readonly scope: Scope.Scope
  readonly setups: ReadonlyMap<string, { readonly status: string }>
  readonly now: Effect.Effect<string>
  readonly switchCheckout: (
    checkout: string,
    name: string,
  ) => Effect.Effect<void, GitError | GitInvalidBranchName>
  readonly create: CreateArenaSession
  readonly end: (
    sessionId: string,
    options: { readonly removeWorktree: boolean },
  ) => Effect.Effect<Session, SessionNotFound | GitError>
}) => {
  const {
    repo,
    projects,
    git,
    arena,
    events,
    usageRepo,
    outcomes,
    scope,
    setups,
    now,
    switchCheckout,
    create,
    end,
  } = deps

  const createGroup = Effect.fn("SessionService.createGroup")(function* (options: {
    readonly projectId: string
    readonly prompt: string
    readonly title?: string | undefined
    readonly baseBranch?: string | undefined
    readonly attachments?: ReadonlyArray<AttachmentUpload> | undefined
    readonly mentions?: ReadonlyArray<string> | undefined
    readonly autonomy?: Autonomy | undefined
    readonly excludedMemories?: ReadonlyArray<string> | undefined
    readonly runs: ReadonlyArray<CompareRunRequest>
  }) {
    const refuse = (reason: string) => new CompareUnavailable({ reason })
    if (options.runs.length < COMPARE_RUNS.min || options.runs.length > COMPARE_RUNS.max) {
      return yield* refuse(
        `Pick from ${COMPARE_RUNS.min} to ${COMPARE_RUNS.max} models to compare.`,
      )
    }
    if (isNoProject(options.projectId)) {
      return yield* refuse("Comparing models needs a project: each one works on a branch.")
    }
    const prompt = options.prompt.trim()
    if (prompt === "") return yield* refuse("Write the prompt the models will work on.")
    const project = yield* projects.get(options.projectId)
    const requested = options.baseBranch?.trim()
    if (requested) yield* switchCheckout(project.localPath, requested)
    const base = yield* git.revParse(project.localPath, "HEAD")
    if (base === undefined) {
      return yield* refuse("The repository has no commit yet, so there is nothing to start from.")
    }
    const baseBranch =
      (yield* git.currentBranch(project.localPath).pipe(Effect.orElseSucceed(() => undefined))) ??
      null
    const suites = checkSuitesOf(effectiveSettingsOf(project))
    const title = options.title?.trim() || promptTitle(prompt, 60) || "Compare"
    const groupId = randomUUID()
    yield* arena.initGroup({
      groupId,
      project,
      baseCommit: base,
      baseBranch,
      prompt,
      suites,
    })
    const created: Array<Session> = []
    const undo = Effect.forEach(
      created,
      (session) => end(session.id, { removeWorktree: true }).pipe(Effect.ignore),
      { discard: true },
    )
    for (const run of options.runs) {
      const session = yield* create({
        projectId: project.id,
        title: `${title} · ${runLabel(run)}`,
        prompt,
        attachments: options.attachments,
        mentions: options.mentions,
        excludedMemories: options.excludedMemories,
        provider: run.provider,
        model: run.model,
        effort: run.effort,
        autonomy: options.autonomy,
        worktreeBase: base,
        groupId,
        accountId: run.accountId,
      }).pipe(Effect.tapError(() => undo))
      yield* repo.setGroupBase(session.id, base)
      created.push(session)
    }
    if (suites.length > 0) {
      yield* arena.runBaseline(groupId, project).pipe(
        Effect.catch((error) =>
          Effect.logWarning("could not run Arena baseline", {
            groupId,
            error: String(error),
          }),
        ),
        Effect.forkIn(scope),
      )
    }
    yield* events.publishListChanged
    return created
  })

  const diffs = new Map<
    string,
    { readonly base: string; readonly fingerprint: string; readonly diff: WorkingTreeDiff }
  >()

  const diffAt = (session: Session, base: string, revision: CheckRevision | null) =>
    Effect.gen(function* () {
      const kept = diffs.get(session.id)
      if (revision !== null && kept?.base === base && kept.fingerprint === revision.fingerprint) {
        return kept.diff
      }
      diffs.delete(session.id)
      const diff = yield* git.diff(session.worktreePath, base)
      if (revision !== null) {
        diffs.set(session.id, { base, fingerprint: revision.fingerprint, diff })
        for (const oldest of diffs.keys()) {
          if (diffs.size <= DIFFS_KEPT) break
          diffs.delete(oldest)
        }
      }
      return diff
    }).pipe(Effect.orElseSucceed(() => null))

  const loadGroupContext = (groupId: string) =>
    Effect.gen(function* () {
      const { sessions, base } = yield* repo.listGroup(groupId)
      if (sessions.length === 0) {
        return yield* new CompareUnavailable({
          reason: "These runs are not in Humanity any more.",
        })
      }
      const first = sessions[0]!
      const project = yield* projects
        .get(first.projectId)
        .pipe(
          Effect.mapError(
            () => new CompareUnavailable({ reason: "This Arena's project is gone." }),
          ),
        )
      return { sessions, base, project }
    })

  const compareGroup = Effect.fn("SessionService.compareGroup")(function* (groupId: string) {
    const { sessions, base, project } = yield* loadGroupContext(groupId)
    const currentSuites = checkSuitesOf(effectiveSettingsOf(project))
    const extraUserMessages = new Map<string, number>()
    const setupNotes = new Map<string, string>()
    const patterns = effectiveSettingsOf(project).sensitivePaths
    const revisions = new Map<string, CheckRevision | null>()
    const perRun = yield* Effect.forEach(
      sessions,
      (session) =>
        Effect.gen(function* () {
          const ended = session.status === "ended"
          if (ended) diffs.delete(session.id)
          const revision = ended ? null : yield* checkRevision(git, session.worktreePath, patterns)
          revisions.set(session.id, revision)
          const diff = base === null || ended ? null : yield* diffAt(session, base, revision)
          const userCount = yield* repo.countMessages(session.id, "user")
          if (userCount > 1) extraUserMessages.set(session.id, userCount - 1)
          const setup = setups.get(session.id)
          if (setup?.status === "failed") {
            const label = session.model ?? PROVIDER_NAMES[session.provider]
            setupNotes.set(session.id, `Worktree setup failed for ${label}.`)
          }
          return {
            session,
            diff,
            amount: yield* usageRepo.sessionTotal(session.id),
            workingMs: (yield* repo.timeSpent(session.id, yield* now)).workingMs,
            lastMessage: agentText(yield* repo.lastAgentMessage(session.id)),
          }
        }),
      { concurrency: 4 },
    )
    if (base !== null) {
      const baseBranch =
        (yield* git.currentBranch(project.localPath).pipe(Effect.orElseSucceed(() => undefined))) ??
        null
      yield* arena.ensureGroup({
        groupId,
        project,
        baseCommit: base,
        baseBranch,
        prompt: "",
        suites: currentSuites,
      })
    }
    const inspected = yield* arena.inspect({
      groupId,
      project,
      sessions,
      currentSuites,
      revisions,
      extraUserMessages,
      setupNotes,
    })
    const runs = perRun.map((run) => ({
      ...run,
      evaluation: inspected.evaluations.get(run.session.id) ?? null,
    }))
    return { groupId, base, runs, arena: inspected.arena } satisfies GroupComparison
  })

  const verifyArena = Effect.fn("SessionService.verifyArena")(function* (
    groupId: string,
    sessionId?: string | undefined,
  ) {
    const { sessions, base, project } = yield* loadGroupContext(groupId)
    if (base === null) {
      return yield* new CompareUnavailable({
        reason: "This Arena has no recorded base commit to verify against.",
      })
    }
    const suites = checkSuitesOf(effectiveSettingsOf(project))
    const baseBranch =
      (yield* git.currentBranch(project.localPath).pipe(Effect.orElseSucceed(() => undefined))) ??
      null
    yield* arena.ensureGroup({
      groupId,
      project,
      baseCommit: base,
      baseBranch,
      prompt: "",
      suites,
    })
    yield* arena.syncSuitesIfEmpty(groupId, suites)
    if (suites.length === 0) {
      return yield* new CompareUnavailable({
        reason: `No checks are set for ${project.name}. Add them in Settings, under Projects.`,
      })
    }
    const targets =
      sessionId === undefined
        ? sessions.filter(
            (session) =>
              session.status !== "running" &&
              session.status !== "waiting_for_human" &&
              session.status !== "ended",
          )
        : sessions.filter((session) => session.id === sessionId)
    if (sessionId !== undefined && targets.length === 0) {
      return yield* new CompareUnavailable({
        reason: "That candidate is not part of this Arena.",
      })
    }
    yield* arena.runBaseline(groupId, project)
    const patterns = effectiveSettingsOf(project).sensitivePaths
    yield* Effect.forEach(
      targets,
      (session) =>
        Effect.andThen(
          arena.evaluateCandidate(groupId, session, project, patterns),
          outcomes.evaluated(session.id),
        ),
      { concurrency: 2 },
    )
    return yield* compareGroup(groupId)
  })

  const keepArenaRun = Effect.fn("SessionService.keepArenaRun")(function* (options: {
    readonly groupId: string
    readonly sessionId: string
    readonly endOthers: boolean
    readonly removeWorktrees: boolean
  }) {
    const { sessions, base, project } = yield* loadGroupContext(options.groupId)
    const kept = sessions.find((session) => session.id === options.sessionId)
    if (kept === undefined) {
      return yield* new CompareUnavailable({
        reason: "That candidate is not part of this Arena.",
      })
    }
    if (base !== null) {
      const baseBranch =
        (yield* git.currentBranch(project.localPath).pipe(Effect.orElseSucceed(() => undefined))) ??
        null
      yield* arena.ensureGroup({
        groupId: options.groupId,
        project,
        baseCommit: base,
        baseBranch,
        prompt: "",
        suites: checkSuitesOf(effectiveSettingsOf(project)),
      })
    }
    if (options.endOthers) {
      const others = sessions.filter(
        (session) => session.id !== kept.id && session.status !== "ended",
      )
      for (const other of others) {
        yield* end(other.id, { removeWorktree: other.inWorktree && options.removeWorktrees })
      }
    }
    yield* arena.recordDecision(options.groupId, {
      kind: "kept",
      sessionId: kept.id,
      decidedAt: yield* now,
      targetBranch: kept.branch,
      recoveryRef: null,
      sourceSessions: [kept.id],
    })
    return yield* compareGroup(options.groupId)
  })

  const previewArenaApply = Effect.fn("SessionService.previewArenaApply")(function* (
    groupId: string,
    sessionId: string,
  ) {
    const { sessions, base, project } = yield* loadGroupContext(groupId)
    if (base === null) {
      return yield* new CompareUnavailable({
        reason: "This Arena has no recorded base commit.",
      })
    }
    const candidate = sessions.find((session) => session.id === sessionId)
    if (candidate === undefined) {
      return yield* new CompareUnavailable({
        reason: "That candidate is not part of this Arena.",
      })
    }
    return yield* arena.previewApply(groupId, candidate, project, base)
  })

  const applyArenaRun = Effect.fn("SessionService.applyArenaRun")(function* (options: {
    readonly groupId: string
    readonly sessionId: string
    readonly createRecoveryPoint: boolean
  }) {
    const { sessions, base, project } = yield* loadGroupContext(options.groupId)
    if (base === null) {
      return yield* new CompareUnavailable({
        reason: "This Arena has no recorded base commit.",
      })
    }
    const candidate = sessions.find((session) => session.id === options.sessionId)
    if (candidate === undefined) {
      return yield* new CompareUnavailable({
        reason: "That candidate is not part of this Arena.",
      })
    }
    const baseBranch =
      (yield* git.currentBranch(project.localPath).pipe(Effect.orElseSucceed(() => undefined))) ??
      null
    yield* arena.ensureGroup({
      groupId: options.groupId,
      project,
      baseCommit: base,
      baseBranch,
      prompt: "",
      suites: checkSuitesOf(effectiveSettingsOf(project)),
    })
    return yield* arena.applyToOriginalBranch(
      options.groupId,
      candidate,
      project,
      base,
      options.createRecoveryPoint,
    )
  })

  const combineArenaRuns = Effect.fn("SessionService.combineArenaRuns")(function* (options: {
    readonly groupId: string
    readonly picks: ReadonlyArray<ArenaCombinePick>
  }) {
    const { sessions, base, project } = yield* loadGroupContext(options.groupId)
    if (base === null) {
      return yield* new CompareUnavailable({
        reason: "This Arena has no recorded base commit.",
      })
    }
    if (options.picks.length === 0) {
      return yield* new CompareUnavailable({
        reason: "Select at least one file to combine.",
      })
    }
    const seen = new Set<string>()
    for (const pick of options.picks) {
      if (seen.has(pick.filePath)) {
        return yield* new CompareUnavailable({
          reason: `Choose only one candidate for "${pick.filePath}".`,
        })
      }
      seen.add(pick.filePath)
    }
    const byId = new Map(sessions.map((session) => [session.id as string, session]))
    const first = sessions[0]!
    const baseTitle = first.title.includes(" · ")
      ? first.title.slice(0, first.title.lastIndexOf(" · "))
      : first.title
    const combined = yield* create({
      projectId: project.id,
      title: `${baseTitle} · Combined`,
      provider: first.provider,
      model: first.model ?? undefined,
      effort: first.effort ?? undefined,
      autonomy: first.autonomy,
      worktreeBase: base,
      groupId: options.groupId,
    }).pipe(Effect.catchTag("AttachmentRejected", Effect.die))
    yield* repo.setGroupBase(combined.id, base)
    yield* arena
      .combineFiles(combined.worktreePath, byId, base, options.picks)
      .pipe(Effect.tapError(() => end(combined.id, { removeWorktree: true }).pipe(Effect.ignore)))
    const patterns = effectiveSettingsOf(project).sensitivePaths
    const suites = checkSuitesOf(effectiveSettingsOf(project))
    const baseBranch =
      (yield* git.currentBranch(project.localPath).pipe(Effect.orElseSucceed(() => undefined))) ??
      null
    yield* arena.ensureGroup({
      groupId: options.groupId,
      project,
      baseCommit: base,
      baseBranch,
      prompt: "",
      suites,
    })
    yield* outcomes.combined(combined.id)
    yield* arena.evaluateCandidate(options.groupId, combined, project, patterns)
    yield* outcomes.evaluated(combined.id)
    const sourceSessions = [...new Set(options.picks.map((pick) => pick.sessionId))]
    yield* arena.recordDecision(options.groupId, {
      kind: "combined",
      sessionId: combined.id,
      decidedAt: yield* now,
      targetBranch: combined.branch,
      recoveryRef: null,
      sourceSessions,
    })
    yield* events.publishListChanged
    return combined
  })

  return {
    createGroup,
    compareGroup,
    verifyArena,
    keepArenaRun,
    previewArenaApply,
    applyArenaRun,
    combineArenaRuns,
  }
}
