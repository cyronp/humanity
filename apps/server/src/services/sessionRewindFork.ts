import {
  type Autonomy,
  onlyInAuto,
  type AgentRefused,
  type AgentProvider,
  type Attachment,
  type AttachmentRejected,
  type ChatMessage,
  ForkUnavailable,
  type GitBranchExists,
  type GitInvalidBranchName,
  type GitRefNotFound,
  isNoProject,
  type MessageContent,
  type Preset,
  type PresetNotFound,
  type ProjectNotFound,
  type ReasoningEffort,
  REWIND_PREVIEW_LIMIT,
  type RewindPreview,
  RewindUnavailable,
  type Session,
  SessionEnded,
  type SessionEvent,
  type SessionId,
  type SessionNotFound,
  type SessionRelation,
  type ToolCall,
} from "@humanity/contracts"
import { Effect, type FileSystem, Option } from "effect"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import { FORK_SEARCH_LIMIT, forkPoint } from "../agent/forkPoint.ts"
import { buildHandoff, historyEntries, latestPlan } from "../agent/handoff.ts"
import { PROVIDER_TRAITS } from "../agent/providerTraits.ts"
import type { CheckpointStore } from "../checkpoints/CheckpointStore.ts"
import type { CheckpointRepo } from "../db/CheckpointRepo.ts"
import type { SessionRepo } from "../db/SessionRepo.ts"
import type { ServerConfig } from "../ServerConfig.ts"
import type { TerminalService } from "../terminal/TerminalService.ts"
import { removeUnlisted } from "./removeUnlisted.ts"
import type { GitError, GitService } from "./GitService.ts"
import type { SessionEvents } from "./SessionEvents.ts"

export interface SessionLineage {
  readonly parentId: SessionId
  readonly relation: SessionRelation
  readonly forkedAtMessageId?: string | undefined
}

type CreateForkedSession = (options: {
  readonly projectId: string
  readonly title?: string | undefined
  readonly provider?: AgentProvider | undefined
  readonly model?: string | undefined
  readonly effort?: ReasoningEffort | undefined
  readonly lineage?: SessionLineage | undefined
  readonly autonomy?: Autonomy | undefined
  readonly worktreeBase?: string | undefined
  readonly preset?: Preset | null | undefined
}) => Effect.Effect<
  Session,
  | ProjectNotFound
  | GitError
  | GitBranchExists
  | GitInvalidBranchName
  | GitRefNotFound
  | AttachmentRejected
  | PresetNotFound
  | AgentRefused
>

export const makeSessionRewindFork = (deps: {
  readonly repo: SessionRepo["Service"]
  readonly checkpointRepo: CheckpointRepo["Service"]
  readonly checkpoints: CheckpointStore["Service"]
  readonly terminals: TerminalService["Service"]
  readonly events: SessionEvents["Service"]
  readonly config: ServerConfig["Service"]
  readonly fs: FileSystem.FileSystem
  readonly git: GitService["Service"]
  readonly resumeFallback: Map<string, string>
  readonly now: Effect.Effect<string>
  readonly get: (sessionId: string) => Effect.Effect<Session, SessionNotFound>
  readonly stopRun: (sessionId: string) => Effect.Effect<void>
  readonly noteForAgent: (sessionId: string, text: string) => Effect.Effect<void>
  readonly headOf: (folder: string) => Effect.Effect<string | null>
  readonly snapshotOf: (sessionId: string) => Effect.Effect<SessionEvent, SessionNotFound>
  readonly addMessage: (
    sessionId: string,
    content: MessageContent,
    raw?: unknown,
  ) => Effect.Effect<ChatMessage>
  readonly create: CreateForkedSession
}) => {
  const {
    repo,
    checkpointRepo,
    checkpoints,
    terminals,
    events,
    config,
    fs,
    git,
    resumeFallback,
    now,
    get,
    stopRun,
    noteForAgent,
    headOf,
    snapshotOf,
    addMessage,
    create,
  } = deps

  const rewindRefused = (reason: string) => new RewindUnavailable({ reason })

  const notWhileWorking = (session: Session) =>
    session.status === "running" || session.status === "waiting_for_human"
      ? Effect.fail(
          rewindRefused(
            "The agent is still working. Wait until it is idle, or stop it, before rewinding.",
          ),
        )
      : Effect.void

  const rewindTarget = (sessionId: string, messageId: string) =>
    Effect.gen(function* () {
      const messages = yield* repo.listMessages(sessionId)
      const at = messages.findIndex((message) => message.id === messageId)
      const target = messages[at]
      if (target?.content._tag !== "user") {
        return yield* rewindRefused("That message is not in this thread any more.")
      }
      return { messages, at, text: target.content.text }
    })

  const firstLine = (text: string) => {
    const line = text.trim().split("\n")[0] ?? ""
    return line.length > 80 ? `${line.slice(0, 79)}…` : line
  }

  const unreadable = (error: { readonly reason: string }) =>
    rewindRefused(`Humanity could not read the checkpoint: ${error.reason}`)

  const rewindPreview = Effect.fn("SessionService.rewindPreview")(function* (
    sessionId: string,
    messageId: string,
  ) {
    const session = yield* get(sessionId)
    const { messages, at } = yield* rewindTarget(sessionId, messageId)
    const checkpoint = yield* checkpointRepo.find(sessionId, messageId, "turn")
    const busyTerminals = yield* terminals.list({ _tag: "Session", sessionId: session.id }).pipe(
      Effect.map((listed) => listed.filter((terminal) => terminal.busy === true).length),
      Effect.orElseSucceed(() => 0),
    )
    const base = {
      messageId,
      removedMessages: messages.length - at,
      sharedCheckout: !session.inWorktree && !isNoProject(session.projectId),
      busyTerminals,
    }
    if (Option.isNone(checkpoint) || session.status === "ended") {
      return { ...base, checkpoint: false, changes: [], changed: 0 } satisfies RewindPreview
    }
    const { changes } = yield* checkpoints
      .changesSince(sessionId, session.worktreePath, checkpoint.value.commit)
      .pipe(Effect.mapError(unreadable))
    return {
      ...base,
      checkpoint: true,
      changes: changes.slice(0, REWIND_PREVIEW_LIMIT),
      changed: changes.length,
    } satisfies RewindPreview
  })

  const rewind = Effect.fn("SessionService.rewind")(function* (
    sessionId: string,
    messageId: string,
    options: { readonly files: boolean; readonly conversation: boolean },
  ) {
    const session = yield* get(sessionId)
    if (session.status === "ended") return yield* new SessionEnded({ sessionId })
    yield* notWhileWorking(session)
    if (!options.files && !options.conversation) {
      return yield* rewindRefused("Pick what to rewind: the files, the conversation or both.")
    }
    const { messages, at, text } = yield* rewindTarget(sessionId, messageId)
    const checkpoint = options.files
      ? yield* checkpointRepo.find(sessionId, messageId, "turn")
      : Option.none()
    if (options.files && Option.isNone(checkpoint)) {
      return yield* rewindRefused(
        "Humanity has no checkpoint of the files from before this message: it was sent before Humanity kept checkpoints, or taking it failed.",
      )
    }

    let restored = 0
    let before: string | undefined
    if (Option.isSome(checkpoint)) {
      const notRestored = (error: { readonly reason: string }) =>
        rewindRefused(`The files were not restored: ${error.reason}`)
      const { current } = yield* checkpoints
        .changesSince(sessionId, session.worktreePath, checkpoint.value.commit)
        .pipe(Effect.mapError(notRestored))
      const changes = yield* checkpoints
        .restore(sessionId, session.worktreePath, checkpoint.value.commit, current)
        .pipe(Effect.mapError(notRestored))
      restored = changes.length
      before = current
    }

    if (options.conversation) {
      yield* stopRun(sessionId)
      const switchedSince = messages
        .slice(at)
        .some((message) => message.content._tag === "provider_switch")
      const point = forkPoint({
        provider: session.provider,
        sdkSessionId: session.sdkSessionId,
        newestFirst: yield* repo.rawBefore(sessionId, messageId, FORK_SEARCH_LIMIT),
        switchedSince,
      })
      const removed = yield* repo.truncateFrom(sessionId, messageId)
      yield* checkpointRepo.removeForMessages(
        sessionId,
        removed.map((message) => message.id),
      )
      yield* repo.forgetParked(sessionId)
      const toolCalls = yield* repo.listToolCalls(sessionId)
      const whole = buildHandoff({
        entries: historyEntries(messages.slice(0, at), toolCalls, session.provider),
        since: 1,
        from: session.provider,
        to: session.provider,
        resumed: false,
        plan: latestPlan(toolCalls),
        reason: "rewind",
      })
      if (point._tag === "Native") {
        yield* repo.setPendingFork(sessionId, point.at)
        yield* repo.setPendingHandoff(sessionId, null)
        if (whole === undefined) resumeFallback.delete(sessionId)
        else resumeFallback.set(sessionId, whole.text)
      } else {
        yield* repo.setPendingFork(sessionId, null)
        yield* repo.setPendingHandoff(sessionId, whole?.text ?? null)
        yield* repo.update(sessionId, { sdkSessionId: null, updatedAt: yield* now })
        resumeFallback.delete(sessionId)
      }
      if (!options.files) {
        yield* noteForAgent(
          sessionId,
          "[Humanity] The human rewound this conversation to an earlier point but kept the files as they are now, so they may differ from what you remember. Read a file again before you rely on it or change it.",
        )
      }
    } else if (restored > 0 && session.sdkSessionId !== null) {
      yield* noteForAgent(
        sessionId,
        `[Humanity] The human restored the files in ${session.worktreePath} to how they were before their message "${firstLine(text)}". Changes made since then may be gone; read a file again before you rely on it or change it.`,
      )
    }

    const notice: ChatMessage = {
      id: randomUUID(),
      sessionId: session.id,
      content: {
        _tag: "rewind",
        conversation: options.conversation,
        restored,
        undo: before !== undefined && restored > 0 ? "available" : "none",
        message: firstLine(text),
      },
      createdAt: yield* now,
    }
    yield* repo.insertMessage(notice, undefined)
    if (before !== undefined && restored > 0) {
      yield* checkpointRepo.insert({
        id: randomUUID(),
        sessionId,
        messageId: notice.id,
        kind: "before_rewind",
        commit: before,
        folder: session.worktreePath,
        head: yield* headOf(session.worktreePath),
        createdAt: notice.createdAt,
      })
    }
    if (options.conversation) {
      yield* events.publish(sessionId, yield* snapshotOf(sessionId))
    } else {
      yield* events.publish(sessionId, { _tag: "AgentMessage", message: notice })
    }
    const updated = yield* get(sessionId)
    yield* events.publish(sessionId, { _tag: "SessionUpdated", session: updated })
    yield* events.publishListChanged
    return updated
  })

  const undoRewind = Effect.fn("SessionService.undoRewind")(function* (
    sessionId: string,
    messageId: string,
  ) {
    const session = yield* get(sessionId)
    if (session.status === "ended") return yield* new SessionEnded({ sessionId })
    yield* notWhileWorking(session)
    const messages = yield* repo.listMessages(sessionId)
    const at = messages.findIndex((message) => message.id === messageId)
    const notice = messages[at]
    const later = messages.slice(at + 1).some((message) => message.content._tag === "user")
    const checkpoint = yield* checkpointRepo.find(sessionId, messageId, "before_rewind")
    if (
      notice?.content._tag !== "rewind" ||
      notice.content.undo !== "available" ||
      later ||
      Option.isNone(checkpoint)
    ) {
      return yield* rewindRefused(
        "This restore can't be undone any more: the conversation went on since.",
      )
    }
    const { current } = yield* checkpoints
      .changesSince(sessionId, session.worktreePath, checkpoint.value.commit)
      .pipe(Effect.mapError(unreadable))
    yield* checkpoints
      .restore(sessionId, session.worktreePath, checkpoint.value.commit, current)
      .pipe(
        Effect.mapError((error) => rewindRefused(`The files were not put back: ${error.reason}`)),
      )
    const message: ChatMessage = { ...notice, content: { ...notice.content, undo: "done" } }
    yield* repo.updateMessage(message)
    yield* events.publish(sessionId, { _tag: "MessageUpdated", message })
    if (session.sdkSessionId !== null || (yield* repo.getPendingFork(sessionId)) !== null) {
      yield* noteForAgent(
        sessionId,
        "[Humanity] The human undid a restore of the files: they are back to how they were just before it. Read a file again before you rely on it or change it.",
      )
    }
  })

  const forkRefused = (reason: string) => new ForkUnavailable({ reason })

  const copyAttachments = (from: string, to: string, attachments: ReadonlyArray<Attachment>) =>
    Effect.gen(function* () {
      if (attachments.length === 0) return attachments
      const dir = join(config.attachmentsDir, to)
      yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.orDie)
      const createdAt = yield* now
      return yield* Effect.forEach(attachments, (attachment) =>
        Effect.gen(function* () {
          const copy: Attachment = { ...attachment, id: randomUUID() }
          yield* fs
            .copyFile(join(config.attachmentsDir, from, attachment.id), join(dir, copy.id))
            .pipe(Effect.ignore)
          yield* repo.insertAttachment(to, copy, createdAt)
          return copy
        }),
      )
    })

  const copyConversation = (
    source: Session,
    target: SessionId,
    messages: ReadonlyArray<ChatMessage>,
    toolCalls: ReadonlyArray<ToolCall>,
  ) =>
    Effect.gen(function* () {
      const copies: Array<ChatMessage> = []
      for (const message of messages) {
        const content =
          message.content._tag === "user" && (message.content.attachments ?? []).length > 0
            ? {
                ...message.content,
                attachments: yield* copyAttachments(
                  source.id,
                  target,
                  message.content.attachments ?? [],
                ),
              }
            : message.content
        copies.push({ ...message, id: randomUUID(), sessionId: target, content })
      }
      yield* repo.insertCopies(
        copies,
        toolCalls.map((call) => ({ ...call, id: randomUUID(), sessionId: target })),
      )
    })

  const matchFiles = (target: string, listed: ReadonlyArray<string>) =>
    removeUnlisted(git, fs, target, listed)

  const fork = Effect.fn("SessionService.fork")(function* (
    sessionId: string,
    messageId: string | undefined,
  ) {
    const source = yield* get(sessionId)
    if (source.status === "ended") {
      return yield* forkRefused("An ended thread can't be forked.")
    }
    if (source.status === "running" || source.status === "waiting_for_human") {
      return yield* forkRefused(
        "The agent is still working. Wait until it is idle, or stop it, before forking.",
      )
    }
    const plain = isNoProject(source.projectId)
    const messages = yield* repo.listMessages(sessionId)
    const at =
      messageId === undefined
        ? messages.length
        : messages.findIndex((message) => message.id === messageId)
    const forkedAt = messages[at]
    if (messageId !== undefined && forkedAt?.content._tag !== "user") {
      return yield* forkRefused("That message is not in this thread any more.")
    }
    const unreadableFork = (error: { readonly reason: string }) =>
      forkRefused(`Humanity could not copy the thread's files: ${error.reason}`)

    let commit: string
    let head: string | null
    if (messageId === undefined) {
      const latest = yield* checkpointRepo.latest(sessionId)
      commit = yield* checkpoints
        .snapshot(sessionId, source.worktreePath, Option.getOrUndefined(latest)?.commit)
        .pipe(Effect.mapError(unreadableFork))
      head = yield* headOf(source.worktreePath)
    } else {
      const checkpoint = yield* checkpointRepo.find(sessionId, messageId, "turn")
      if (Option.isNone(checkpoint)) {
        return yield* forkRefused(
          "Humanity has no checkpoint of the files from that point, so it can't fork from there. Fork the whole thread instead.",
        )
      }
      commit = checkpoint.value.commit
      head = checkpoint.value.head ?? (yield* headOf(source.worktreePath))
    }

    const created = yield* create({
      projectId: source.projectId,
      title: `${source.title} (fork)`,
      provider: source.provider,
      model: source.model ?? undefined,
      effort: source.effort ?? undefined,
      ...(onlyInAuto(source.provider) ? { autonomy: "auto" } : {}),
      lineage: {
        parentId: source.id,
        relation: "forked",
        forkedAtMessageId: messageId,
      },
      worktreeBase: head ?? "HEAD",
      preset: yield* repo.getPreset(source.id),
    }).pipe(Effect.catchTags({ AttachmentRejected: Effect.die, PresetNotFound: Effect.die }))
    const accountId = yield* repo.getAccountId(sessionId)
    yield* repo.setAccountId(created.id, accountId)

    const filesCopied = yield* checkpoints
      .materialize(sessionId, commit, created.worktreePath)
      .pipe(
        Effect.flatMap((listed) =>
          plain ? Effect.void : matchFiles(created.worktreePath, listed),
        ),
        Effect.as(undefined),
        Effect.catch((error) => Effect.succeed("reason" in error ? error.reason : error.message)),
      )

    const kept = messages.slice(0, at)
    const used = new Set(
      kept.flatMap((message) =>
        message.content._tag === "assistant"
          ? message.content.blocks.flatMap((block) =>
              block._tag === "tool_use" ? [block.toolUseId] : [],
            )
          : [],
      ),
    )
    const toolCalls = (yield* repo.listToolCalls(sessionId)).filter((call) =>
      used.has(call.toolUseId),
    )
    yield* copyConversation(source, created.id, kept, toolCalls)

    const whole = buildHandoff({
      entries: historyEntries(kept, toolCalls, source.provider),
      since: 1,
      from: source.provider,
      to: source.provider,
      resumed: false,
      plan: latestPlan(toolCalls),
      reason: "fork",
    })
    const point = PROVIDER_TRAITS[source.provider].forksOwnThread
      ? forkPoint({
          provider: source.provider,
          sdkSessionId: source.sdkSessionId,
          newestFirst: yield* repo.rawBefore(sessionId, messageId, FORK_SEARCH_LIMIT),
          switchedSince: messages
            .slice(at)
            .some((message) => message.content._tag === "provider_switch"),
        })
      : ({ _tag: "Handoff" } as const)
    if (point._tag === "Native" && source.sdkSessionId !== null) {
      yield* repo.update(created.id, {
        sdkSessionId: source.sdkSessionId,
        updatedAt: created.updatedAt,
      })
      yield* repo.setPendingFork(created.id, point.at)
      if (whole !== undefined) resumeFallback.set(created.id, whole.text)
    } else {
      yield* repo.setPendingHandoff(created.id, whole?.text ?? null)
    }

    yield* addMessage(created.id, {
      _tag: "notice",
      level: filesCopied === undefined ? "info" : "warning",
      forkedFrom: source.id,
      text:
        filesCopied === undefined
          ? `Forked from “${source.title}”, in a ${plain ? "folder" : "worktree"} of its own with the files as they were then. The agent gets the conversation above with your first message.`
          : `Forked from “${source.title}”, but its files were not copied (${filesCopied}): ${plain ? "its folder is empty" : "the worktree has the files of the branch"}. The agent gets the conversation above with your first message.`,
    })
    const updated = yield* get(created.id)
    yield* events.publish(created.id, { _tag: "SessionUpdated", session: updated })
    yield* events.publishListChanged
    return updated
  })

  return {
    rewindPreview,
    rewind,
    undoRewind,
    fork,
  }
}
