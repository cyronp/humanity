import {
  type AgentProvider,
  AUTO_TOOLS,
  BranchNotCheckedOut,
  type ChatMessage,
  DEFAULT_ACCOUNT,
  type DiffScope,
  type GitNotARepository,
  isNoProject,
  type MessageContent,
  NothingToCommit,
  SecretsFound,
  type Session,
  SessionBusy,
  type SessionNotFound,
  toolMode,
  type TurnChangesUnavailable,
  type WorkingTreeDiff,
  type WritingPreferences,
  onlyInAuto,
  WritingUnavailable,
} from "@humanity/contracts"
import { Effect, type FileSystem, Option, Stream } from "effect"
import type { AgentRunner, PermissionDecision } from "../agent/AgentRunner.ts"
import { PROVIDER_TRAITS } from "../agent/providerTraits.ts"
import {
  cleanCommitMessage,
  commitMessagePrompt,
  draftReply,
  WRITER_DENIAL,
} from "../agent/writing.ts"
import type { CheckpointRepo } from "../db/CheckpointRepo.ts"
import type { ServerConfig } from "../ServerConfig.ts"
import type { FileSearchService } from "./FileSearchService.ts"
import type { LoggedCommit } from "./gitParsers.ts"
import type { DiffOptions, GitService } from "./GitService.ts"
import type { PreferencesService } from "./PreferencesService.ts"
import { projectEnvironmentVariables } from "./projectEnvironment.ts"
import type { ProjectService } from "./ProjectService.ts"
import type { ProviderRegistry } from "./ProviderAccounts.ts"
import { scanUncommitted } from "./secretScan.ts"
import { threadBranch } from "./sessionHelpers.ts"

export const COMMIT_LIST_LIMIT = 50

export interface ThreadDiffOptions extends DiffOptions {
  readonly scope?: DiffScope | undefined
  readonly base?: string | undefined
}

export interface LoggedBranchCommits {
  readonly branch: string
  readonly base: string | null
  readonly commits: ReadonlyArray<LoggedCommit>
  readonly more: boolean
}

export const makeSessionGit = (deps: {
  readonly git: GitService["Service"]
  readonly projects: ProjectService["Service"]
  readonly checkpointRepo: CheckpointRepo["Service"]
  readonly fileSearch: FileSearchService["Service"]
  readonly preferences: PreferencesService["Service"]
  readonly runner: AgentRunner["Service"]
  readonly fs: FileSystem.FileSystem
  readonly config: ServerConfig["Service"]
  readonly get: (sessionId: string) => Effect.Effect<Session, SessionNotFound>
  readonly requireRepository: (session: Session) => Effect.Effect<void, GitNotARepository>
  readonly turnDiff: (
    sessionId: string,
    messageId: string,
    options: DiffOptions,
  ) => Effect.Effect<WorkingTreeDiff, TurnChangesUnavailable>
  readonly sensitivePatterns: (session: Session) => Effect.Effect<ReadonlyArray<string>>
  readonly sensitiveIn: (
    session: Session,
    toolName: string,
    input: unknown,
  ) => Effect.Effect<string | undefined>
  readonly addMessage: (
    sessionId: string,
    content: MessageContent,
    raw?: unknown,
  ) => Effect.Effect<ChatMessage>
  readonly accountDir: (session: Session) => Effect.Effect<string | undefined>
  readonly accountsOf: (provider: AgentProvider) => ProviderRegistry
}) => {
  const {
    git,
    projects,
    checkpointRepo,
    fileSearch,
    preferences,
    runner,
    fs,
    config,
    get,
    requireRepository,
    turnDiff,
    sensitivePatterns,
    sensitiveIn,
    addMessage,
    accountDir,
    accountsOf,
  } = deps

  const commitDiff = (sessionId: string, sha: string) =>
    Effect.flatMap(get(sessionId), (session) =>
      Effect.andThen(requireRepository(session), git.commitDiff(session.worktreePath, sha)),
    )

  const baseBranch = (session: Session, target: string | undefined) =>
    Effect.gen(function* () {
      const project = yield* projects.get(session.projectId)
      const own = threadBranch(session)
      const names = [target, project.defaultBranch].filter(
        (name): name is string => name !== undefined && name !== own,
      )
      for (const candidate of names.flatMap((name) => [`origin/${name}`, name])) {
        if (yield* git.hasCommit(session.worktreePath, candidate)) return candidate
      }
      return undefined
    })

  const threadStart = (session: Session) =>
    Effect.gen(function* () {
      const own = threadBranch(session)
      const first = Option.getOrUndefined(yield* checkpointRepo.earliest(session.id))
      for (const candidate of [own === null ? null : `origin/${own}`, first?.head ?? null]) {
        if (candidate !== null && (yield* git.hasCommit(session.worktreePath, candidate))) {
          return candidate
        }
      }
      return undefined
    })

  const branchDiff = Effect.fn("SessionService.branchDiff")(function* (
    session: Session,
    target: string | undefined,
    options: DiffOptions,
  ) {
    const cwd = session.worktreePath
    const base = (yield* baseBranch(session, target)) ?? (yield* threadStart(session))
    const forked = base === undefined ? undefined : yield* git.mergeBase(cwd, base, "HEAD")
    const { files } = yield* git.diff(cwd, forked, options)
    return { base: base ?? "HEAD", files } satisfies WorkingTreeDiff
  })

  const diff = Effect.fn("SessionService.diff")(function* (
    sessionId: string,
    { base, scope = "uncommitted", ...options }: ThreadDiffOptions = {},
  ) {
    const session = yield* get(sessionId)
    if (isNoProject(session.projectId) && typeof scope === "string") {
      return { base: "HEAD", files: [] } satisfies WorkingTreeDiff
    }
    if (scope === "uncommitted") {
      return yield* git.diff(session.worktreePath, undefined, options)
    }
    return scope === "branch"
      ? yield* branchDiff(session, base, options)
      : yield* turnDiff(sessionId, scope.turn, options)
  })

  const searchFiles = (sessionId: string, query: string, recent?: ReadonlyArray<string>) =>
    Effect.flatMap(get(sessionId), (session) =>
      fileSearch.search(session.worktreePath, query, recent),
    )

  const commits = Effect.fn("SessionService.commits")(function* (
    sessionId: string,
    target?: string,
  ) {
    const session = yield* get(sessionId)
    yield* requireRepository(session)
    const cwd = session.worktreePath
    const own = threadBranch(session)
    const base = yield* baseBranch(session, target)
    const ref = own === null ? "HEAD" : `refs/heads/${own}`
    const listed = yield* git.log(cwd, ref, { exclude: base, limit: COMMIT_LIST_LIMIT })
    return {
      branch: own ?? "HEAD",
      base: base ?? null,
      ...listed,
    } satisfies LoggedBranchCommits
  })

  const commit = Effect.fn("SessionService.commit")(function* (
    sessionId: string,
    message: string,
    paths?: ReadonlyArray<string>,
    allowSecrets?: boolean,
  ) {
    const session = yield* get(sessionId)
    if (session.status === "running" || session.status === "waiting_for_human") {
      return yield* new SessionBusy({ sessionId })
    }
    yield* requireRepository(session)
    const status = yield* git.status(session.worktreePath)
    const own = threadBranch(session)
    if (own !== null && status.branch !== own) {
      return yield* new BranchNotCheckedOut({ branch: own, checkedOut: status.branch })
    }
    if (status.entries.length === 0) return yield* new NothingToCommit({ sessionId })
    if (allowSecrets !== true) {
      const findings = yield* scanUncommitted(
        git,
        session.worktreePath,
        paths,
        yield* sensitivePatterns(session),
      )
      if (findings.length > 0) return yield* new SecretsFound({ action: "commit", findings })
    }
    const hash = yield* git.commit(session.worktreePath, message.trim(), paths)
    const subject = message.trim().split("\n")[0] ?? ""
    const branch = status.branch ?? session.branch
    yield* addMessage(sessionId, {
      _tag: "notice",
      level: "info",
      text: `Committed ${hash} to ${branch}: ${subject}`,
    })
    return hash
  })

  const draftAgent = (session: Session, settings: WritingPreferences) =>
    Effect.gen(function* () {
      const chosen = settings.model
      const provider = chosen?.provider ?? session.provider
      const configDir =
        provider === session.provider
          ? yield* accountDir(session)
          : yield* Effect.flatMap(accountsOf(provider).activeId, (activeId) =>
              accountsOf(provider).configDirFor(activeId === DEFAULT_ACCOUNT ? null : activeId),
            )
      return {
        provider,
        configDir,
        model: chosen === null ? session.model : chosen.model,
        effort: settings.effort ?? (chosen === null ? session.effort : null),
      }
    })

  const writeText = Effect.fn("SessionService.writeText")(function* (
    sessionId: string,
    prompt: string,
  ) {
    const session = yield* get(sessionId)
    const settings = yield* preferences.writing
    if (!settings.enabled) {
      return yield* new WritingUnavailable({
        reason:
          "Writing commit messages and pull request descriptions is off. Turn it on in Settings, under Commits.",
      })
    }
    const agent = yield* draftAgent(session, settings)
    if (onlyInAuto(agent.provider)) {
      return yield* new WritingUnavailable({
        reason:
          "This thread's agent can't be used to write it. Pick a model in Settings, under Commits.",
      })
    }
    const trustProjectSettings = yield* projects.get(session.projectId).pipe(
      Effect.map((project) => project.settings.trustRepositorySettings),
      Effect.orElseSucceed(() => false),
    )
    const unavailable = (reason: string) => new WritingUnavailable({ reason })
    const contents = yield* Effect.scoped(
      Effect.gen(function* () {
        const run = yield* runner.start({
          provider: agent.provider,
          cwd: session.worktreePath,
          configDir: agent.configDir,
          environment: yield* projectEnvironmentVariables(fs, config, session.projectId),
          resume: undefined,
          model: agent.model ?? undefined,
          effort: agent.effort ?? undefined,
          extensions: { mcpServers: {}, plugins: [] },
          allowedTools: AUTO_TOOLS,
          offersOpenThread: false,
          trustProjectSettings,
          ephemeral: true,
          canUseTool: (request) =>
            Effect.map(
              sensitiveIn(session, request.toolName, request.input),
              (sensitivePath): PermissionDecision =>
                toolMode(request.toolName) === "auto" && sensitivePath === undefined
                  ? { behavior: "allow" }
                  : { behavior: "deny", message: WRITER_DENIAL },
            ),
          asksFirst: (toolName, input) =>
            Effect.map(sensitiveIn(session, toolName, input), (path) => path !== undefined),
        })
        yield* run.send({ text: prompt, attachments: [] })
        return yield* run.messages.pipe(
          Stream.map((raw) => PROVIDER_TRAITS[agent.provider].normalize(raw)),
          Stream.filter((normalized) => normalized._tag === "Message"),
          Stream.map((normalized) => normalized.content),
          Stream.takeUntil((content) => content._tag === "result"),
          Stream.runCollect,
          Effect.mapError((error) => unavailable(error.message)),
        )
      }),
    ).pipe(
      Effect.timeoutOrElse({
        duration: "3 minutes",
        orElse: () => Effect.fail(unavailable("The agent took too long to answer.")),
      }),
    )
    const reply = draftReply(contents)
    if (reply._tag === "Failed") return yield* unavailable(reply.reason)
    return reply.text
  })

  const writeCommitMessage = Effect.fn("SessionService.writeCommitMessage")(function* (
    sessionId: string,
    paths?: ReadonlyArray<string>,
  ) {
    const session = yield* get(sessionId)
    yield* requireRepository(session)
    const changed = yield* git.diff(session.worktreePath)
    const picked =
      paths === undefined
        ? changed.files
        : changed.files.filter(
            (file) =>
              paths.includes(file.filePath) ||
              (file.previousPath !== undefined && paths.includes(file.previousPath)),
          )
    if (picked.length === 0) return yield* new NothingToCommit({ sessionId })
    const recentSubjects = yield* git
      .exec(session.worktreePath, ["log", "-12", "--format=%s"])
      .pipe(
        Effect.map((out) => out.split("\n").filter((line) => line.trim() !== "")),
        Effect.orElseSucceed((): ReadonlyArray<string> => []),
      )
    const text = yield* writeText(sessionId, commitMessagePrompt({ files: picked, recentSubjects }))
    return cleanCommitMessage(text)
  })

  return {
    commitDiff,
    diff,
    searchFiles,
    commits,
    commit,
    writeText,
    writeCommitMessage,
  }
}
