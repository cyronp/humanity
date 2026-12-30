import {
  type AttachmentContent,
  AttachmentNotFound,
  MAX_SIDEBAR_GROUP_DEPTH,
  type Session,
  type SessionNotFound,
  type SessionStatus,
  SidebarGroupNotFound,
  SidebarGroupTooDeep,
  sidebarGroupDepth,
  ThreadFolderMissing,
} from "@humanity/contracts"
import { Effect, type FileSystem, Option } from "effect"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import type { SessionRepo } from "../db/SessionRepo.ts"
import { isInsideDir } from "../paths.ts"
import type { ServerConfig } from "../ServerConfig.ts"
import type { SessionEvents } from "./SessionEvents.ts"

export const makeSessionOrganizing = (deps: {
  readonly repo: SessionRepo["Service"]
  readonly events: SessionEvents["Service"]
  readonly fs: FileSystem.FileSystem
  readonly config: ServerConfig["Service"]
  readonly now: Effect.Effect<string>
  readonly get: (sessionId: string) => Effect.Effect<Session, SessionNotFound>
  readonly setStatus: (
    sessionId: string,
    status: SessionStatus,
    error?: string | null,
  ) => Effect.Effect<void>
  readonly publishSession: (sessionId: string) => Effect.Effect<Session, SessionNotFound>
}) => {
  const { repo, events, fs, config, now, get, setStatus, publishSession } = deps

  const setPinned = Effect.fn("SessionService.setPinned")(function* (
    sessionId: string,
    pinned: boolean,
  ) {
    const session = yield* get(sessionId)
    if ((session.pinnedAt != null) === pinned) return session
    yield* repo.update(sessionId, {
      pinnedAt: pinned ? yield* now : null,
      ...(pinned ? { archivedAt: null } : {}),
      updatedAt: session.updatedAt,
    })
    return yield* publishSession(sessionId)
  })

  const setArchived = Effect.fn("SessionService.setArchived")(function* (
    sessionId: string,
    archived: boolean,
  ) {
    const session = yield* get(sessionId)
    if (!archived && session.status === "ended") {
      const folder = yield* fs.exists(session.worktreePath).pipe(Effect.orElseSucceed(() => false))
      if (!folder) return yield* new ThreadFolderMissing({ path: session.worktreePath })
      yield* repo.update(sessionId, { archivedAt: null, updatedAt: session.updatedAt })
      yield* setStatus(sessionId, "idle")
      return yield* publishSession(sessionId)
    }
    if ((session.archivedAt != null) === archived) return session
    yield* repo.update(sessionId, {
      archivedAt: archived ? yield* now : null,
      ...(archived ? { pinnedAt: null } : {}),
      updatedAt: session.updatedAt,
    })
    return yield* publishSession(sessionId)
  })

  const rename = Effect.fn("SessionService.rename")(function* (sessionId: string, title: string) {
    const session = yield* get(sessionId)
    const trimmed = title.trim()
    if (trimmed === "" || trimmed === session.title) return session
    yield* repo.update(sessionId, {
      title: { text: trimmed, renamedAt: yield* now },
      updatedAt: session.updatedAt,
    })
    return yield* publishSession(sessionId)
  })

  const setUnread = Effect.fn("SessionService.setUnread")(function* (
    sessionId: string,
    unread: boolean,
  ) {
    const session = yield* get(sessionId)
    if ((session.unreadAt != null) === unread) return session
    yield* repo.update(sessionId, {
      unreadAt: unread ? yield* now : null,
      updatedAt: session.updatedAt,
    })
    return yield* publishSession(sessionId)
  })

  const sidebarGroup = (groupId: string) =>
    Effect.flatMap(repo.sidebarGroups, (groups) => {
      const group = groups.find((candidate) => candidate.id === groupId)
      return group === undefined
        ? Effect.fail(new SidebarGroupNotFound({ groupId }))
        : Effect.succeed({ group, groups })
    })

  const addSidebarGroup = Effect.fn("SessionService.addSidebarGroup")(function* (
    name: string,
    parentId: string | null,
  ) {
    if (parentId !== null) {
      const { groups } = yield* sidebarGroup(parentId)
      if (sidebarGroupDepth(groups, parentId) >= MAX_SIDEBAR_GROUP_DEPTH) {
        return yield* new SidebarGroupTooDeep({ maxDepth: MAX_SIDEBAR_GROUP_DEPTH })
      }
    }
    const group = yield* repo.addSidebarGroup({
      id: randomUUID(),
      name: name.trim(),
      parentId,
      createdAt: yield* now,
    })
    yield* events.publishListChanged
    return group
  })

  const renameSidebarGroup = Effect.fn("SessionService.renameSidebarGroup")(function* (
    groupId: string,
    name: string,
  ) {
    const { group } = yield* sidebarGroup(groupId)
    yield* repo.renameSidebarGroup(groupId, name.trim())
    yield* events.publishListChanged
    return { ...group, name: name.trim() }
  })

  const removeSidebarGroup = Effect.fn("SessionService.removeSidebarGroup")(function* (
    groupId: string,
  ) {
    const { group } = yield* sidebarGroup(groupId)
    yield* repo.removeSidebarGroup(group)
    yield* events.publishListChanged
  })

  const setSidebarGroup = Effect.fn("SessionService.setSidebarGroup")(function* (
    sessionId: string,
    groupId: string | null,
  ) {
    const session = yield* get(sessionId)
    if (groupId !== null) yield* sidebarGroup(groupId)
    if ((session.sidebarGroupId ?? null) === groupId) return session
    yield* repo.update(sessionId, { sidebarGroupId: groupId, updatedAt: session.updatedAt })
    return yield* publishSession(sessionId)
  })

  const notes = (sessionId: string) =>
    Effect.andThen(get(sessionId), () => repo.getNotes(sessionId))

  const setNotes = (sessionId: string, text: string) =>
    Effect.gen(function* () {
      yield* get(sessionId)
      return yield* repo.setNotes(sessionId, text, yield* now)
    })

  const timeSpent = (sessionId: string) =>
    Effect.gen(function* () {
      yield* get(sessionId)
      return yield* repo.timeSpent(sessionId, yield* now)
    })

  const attachment = Effect.fn("SessionService.attachment")(function* (
    sessionId: string,
    attachmentId: string,
  ) {
    yield* get(sessionId)
    const found = yield* repo.getAttachment(sessionId, attachmentId)
    const missing = new AttachmentNotFound({ attachmentId })
    if (Option.isNone(found)) return yield* missing
    const path = join(config.attachmentsDir, sessionId, found.value.id)
    if (!isInsideDir(config.attachmentsDir, path)) return yield* missing
    const bytes = yield* fs.readFile(path).pipe(Effect.mapError(() => missing))
    return {
      name: found.value.name,
      mediaType: found.value.mediaType,
      data: Buffer.from(bytes).toString("base64"),
    } satisfies AttachmentContent
  })

  return {
    setPinned,
    setArchived,
    rename,
    setUnread,
    addSidebarGroup,
    renameSidebarGroup,
    removeSidebarGroup,
    setSidebarGroup,
    notes,
    setNotes,
    timeSpent,
    attachment,
  }
}
