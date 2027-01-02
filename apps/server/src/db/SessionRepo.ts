import {
  AgentProvider,
  type Attachment,
  AttachmentKind,
  Autonomy,
  type ChatMessage,
  MessageContent,
  type MessageHit,
  NO_TIME_SPENT,
  NO_USAGE,
  Preset,
  ProjectId,
  ReasoningEffort,
  RESTART_NOTICE,
  type Session,
  SessionId,
  type SessionNotes,
  type SidebarGroup,
  SessionOrigin,
  SessionRelation,
  SessionStatus,
  SessionUsage,
  ThreadPreset,
  type ThreadTimeSpent,
  timeKindOf,
  type TimeSpent,
  TODO_TOOLS,
  type TodoList,
  todoListOf,
  type ToolCall,
  ToolCallStatus,
  ToolResult,
  TRANSCRIPT_PAGE_SIZE,
  type TranscriptPage,
} from "@humanity/contracts"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import type { HandoffSource } from "../agent/handoff.ts"
import { makeSearchReader } from "./searchReader.ts"
import { compactRawAnchor } from "../agent/forkPoint.ts"
import {
  indexMessage,
  pruneOrphans,
  searchMessages,
  unindexMessages,
  unindexSession,
} from "./searchIndex.ts"

const HandoffSourceJson = Schema.Struct({
  since: Schema.Number,
  from: AgentProvider,
  to: AgentProvider,
  resumed: Schema.Boolean,
  plan: Schema.optional(Schema.String),
  entryCount: Schema.Number,
  excluded: Schema.Array(Schema.Number),
  reason: Schema.optional(Schema.Literals(["switch", "rewind", "fork", "fresh", "import"])),
})

const SessionRow = Schema.Struct({
  id: SessionId,
  project_id: ProjectId,
  provider: AgentProvider,
  sdk_session_id: Schema.NullOr(Schema.String),
  title: Schema.String,
  branch: Schema.String,
  worktree_path: Schema.String,
  in_worktree: Schema.Number,
  model: Schema.NullOr(Schema.String),
  effort: Schema.NullOr(ReasoningEffort),
  account_id: Schema.optional(Schema.NullOr(Schema.String)),
  autonomy: Autonomy,
  after_plan: Schema.optional(Schema.NullOr(Autonomy)),
  status: SessionStatus,
  origin: SessionOrigin,
  parent_session_id: Schema.optional(Schema.NullOr(SessionId)),
  relation: Schema.optional(Schema.NullOr(SessionRelation)),
  forked_at_message_id: Schema.optional(Schema.NullOr(Schema.String)),
  group_id: Schema.optional(Schema.NullOr(Schema.String)),
  pinned_at: Schema.optional(Schema.NullOr(Schema.String)),
  archived_at: Schema.optional(Schema.NullOr(Schema.String)),
  sidebar_group_id: Schema.optional(Schema.NullOr(Schema.String)),
  renamed_at: Schema.optional(Schema.NullOr(Schema.String)),
  unread_at: Schema.optional(Schema.NullOr(Schema.String)),
  cli_since: Schema.optional(Schema.NullOr(Schema.String)),
  preset_json: Schema.optional(Schema.NullOr(Schema.fromJsonString(ThreadPreset))),
  created_at: Schema.String,
  updated_at: Schema.String,
})

const toSession = (row: typeof SessionRow.Type): Session => ({
  id: row.id,
  projectId: row.project_id,
  provider: row.provider,
  sdkSessionId: row.sdk_session_id,
  title: row.title,
  branch: row.branch,
  worktreePath: row.worktree_path,
  inWorktree: row.in_worktree !== 0,
  model: row.model,
  effort: row.effort,
  accountId: row.account_id ?? null,
  autonomy: row.autonomy,
  afterPlan: row.after_plan ?? null,
  status: row.status,
  origin: row.origin,
  parentId: row.parent_session_id ?? null,
  relation: row.relation ?? null,
  forkedAtMessageId: row.forked_at_message_id ?? null,
  groupId: row.group_id ?? null,
  pinnedAt: row.pinned_at ?? null,
  archivedAt: row.archived_at ?? null,
  sidebarGroupId: row.sidebar_group_id ?? null,
  unreadAt: row.unread_at ?? null,
  cliSince: row.cli_since ?? null,
  preset: row.preset_json ?? null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const UsageJson = Schema.fromJsonString(SessionUsage)
const UsageRow = Schema.Struct({ usage_json: Schema.NullOr(Schema.String) })

const AttachmentRow = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  kind: AttachmentKind,
  media_type: Schema.String,
  size: Schema.Number,
})

const toAttachment = (row: typeof AttachmentRow.Type): Attachment => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  mediaType: row.media_type,
  size: row.size,
})

const MessageJson = Schema.fromJsonString(MessageContent)

const toolUseIdsOf = (messages: ReadonlyArray<ChatMessage>): Array<string> =>
  messages.flatMap((message) =>
    message.content._tag === "assistant"
      ? message.content.blocks.flatMap((block) =>
          block._tag === "tool_use" ? [block.toolUseId] : [],
        )
      : [],
  )

const chunksOf = <A>(items: ReadonlyArray<A>, size: number): Array<ReadonlyArray<A>> =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  )

const MessageRow = Schema.Struct({
  id: Schema.String,
  session_id: SessionId,
  normalized_json: MessageJson,
  created_at: Schema.String,
})

const ToolOutput = Schema.Struct({
  result: ToolResult,
  structured: Schema.optional(Schema.Unknown),
})
const ToolOutputJson = Schema.fromJsonString(ToolOutput)
const UnknownJson = Schema.fromJsonString(Schema.Unknown)

const ToolCallRow = Schema.Struct({
  id: Schema.String,
  session_id: SessionId,
  tool_use_id: Schema.String,
  tool_name: Schema.String,
  input_json: UnknownJson,
  output_json: Schema.NullOr(ToolOutputJson),
  parent_tool_use_id: Schema.optional(Schema.NullOr(Schema.String)),
  status: ToolCallStatus,
  started_at: Schema.String,
  finished_at: Schema.NullOr(Schema.String),
})

const toToolCall = (row: typeof ToolCallRow.Type): ToolCall => ({
  id: row.id,
  sessionId: row.session_id,
  toolUseId: row.tool_use_id,
  toolName: row.tool_name,
  input: row.input_json,
  output: row.output_json?.result ?? null,
  ...(row.output_json?.structured === undefined
    ? {}
    : { structuredOutput: row.output_json.structured }),
  ...(row.parent_tool_use_id == null ? {} : { parentToolUseId: row.parent_tool_use_id }),
  status: row.status,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
})

const safeJson = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? "null"
  } catch {
    return JSON.stringify({ unserializable: String(value) })
  }
}

export interface ImportIndex {
  readonly bySource: ReadonlyMap<
    string,
    {
      readonly sessionId: SessionId
      readonly mtime: number | null
    }
  >
  readonly sdkSessionIds: ReadonlySet<string>
}

export interface ImportedThreadRows {
  readonly session: Session
  readonly sourceId: string
  /** Null once nothing may write over it. */
  readonly mtime: number | null
  readonly messages: ReadonlyArray<{ readonly message: ChatMessage; readonly raw: unknown }>
  readonly toolCalls: ReadonlyArray<ToolCall>
}

const ImportIndexRow = Schema.Struct({
  id: SessionId,
  sdk_session_id: Schema.NullOr(Schema.String),
  import_source_id: Schema.NullOr(Schema.String),
  import_mtime: Schema.NullOr(Schema.Number),
})

export interface ParkedProvider {
  readonly sessionId: string
  readonly provider: AgentProvider
  readonly accountId: string | null
  readonly sdkSessionId: string
  readonly cwd: string
  readonly seenEntries: number
  readonly parkedAt: string
}

const ParkedRow = Schema.Struct({
  session_id: Schema.String,
  provider: AgentProvider,
  account_key: Schema.String,
  sdk_session_id: Schema.String,
  cwd: Schema.String,
  seen_entries: Schema.Number,
  parked_at: Schema.String,
})

const accountKey = (accountId: string | null) => accountId ?? ""

export interface RawMessage {
  readonly id: string
  readonly role: string
  readonly raw: unknown
}

const RawRow = Schema.Struct({
  id: Schema.String,
  role: Schema.String,
  raw_json: Schema.NullOr(Schema.String),
})

const parseRaw = (json: string | null): unknown => {
  if (json === null) return null
  try {
    return JSON.parse(json)
  } catch {
    return null
  }
}

export class SessionRepo extends Context.Service<
  SessionRepo,
  {
    readonly insert: (session: Session) => Effect.Effect<void>
    readonly get: (sessionId: string) => Effect.Effect<Option.Option<Session>>
    readonly listByProject: (projectId: string) => Effect.Effect<ReadonlyArray<Session>>
    readonly listLive: Effect.Effect<ReadonlyArray<Session>>
    readonly listAll: Effect.Effect<ReadonlyArray<Session>>
    readonly listByStatus: (
      statuses: ReadonlyArray<SessionStatus>,
    ) => Effect.Effect<ReadonlyArray<Session>>
    readonly update: (
      sessionId: string,
      changes: {
        readonly status?: SessionStatus
        readonly provider?: AgentProvider
        readonly sdkSessionId?: string | null
        readonly autonomy?: Autonomy
        readonly afterPlan?: Autonomy | null
        readonly model?: string | null
        readonly effort?: ReasoningEffort | null
        readonly branch?: string
        readonly worktree?: {
          readonly branch: string
          readonly path: string
          readonly shared?: boolean
        }
        readonly detachImport?: true
        readonly pinnedAt?: string | null
        readonly archivedAt?: string | null
        readonly sidebarGroupId?: string | null
        readonly title?: { readonly text: string; readonly renamedAt: string }
        readonly unreadAt?: string | null
        readonly cli?: { readonly since: string | null; readonly cursor: string | null }
        readonly updatedAt: string
      },
    ) => Effect.Effect<void>
    readonly markTurnUnread: (sessionId: string, at: string) => Effect.Effect<void>
    readonly getCliCursor: (sessionId: string) => Effect.Effect<string | null>
    readonly setCliCursor: (sessionId: string, cursor: string) => Effect.Effect<void>
    readonly closeStaleSpans: (sessionIds: ReadonlyArray<string>) => Effect.Effect<void>
    readonly timeSpent: (sessionId: string, now: string) => Effect.Effect<TimeSpent>
    readonly timeInRange: (range: {
      readonly from: string
      readonly to: string
    }) => Effect.Effect<ReadonlyArray<ThreadTimeSpent>>
    readonly getNotes: (sessionId: string) => Effect.Effect<SessionNotes>
    readonly sidebarGroups: Effect.Effect<ReadonlyArray<SidebarGroup>>
    readonly addSidebarGroup: (group: {
      readonly id: string
      readonly name: string
      readonly parentId: string | null
      readonly createdAt: string
    }) => Effect.Effect<SidebarGroup>
    readonly renameSidebarGroup: (groupId: string, name: string) => Effect.Effect<void>
    readonly removeSidebarGroup: (group: SidebarGroup) => Effect.Effect<void>
    readonly remove: (sessionId: string) => Effect.Effect<void>
    readonly archivedFor: (
      sessionId: string,
    ) => Effect.Effect<{ readonly url: string | null; readonly lastAskedAt: string | null }>
    readonly setArchivedFor: (sessionId: string, url: string) => Effect.Effect<void>
    readonly setNotes: (sessionId: string, text: string, at: string) => Effect.Effect<SessionNotes>
    readonly importIndex: Effect.Effect<ImportIndex>
    readonly writeImported: (imported: ImportedThreadRows) => Effect.Effect<boolean>
    readonly getPreset: (sessionId: string) => Effect.Effect<Preset | null>
    readonly setPreset: (sessionId: string, preset: Preset) => Effect.Effect<void>
    readonly getAccountId: (sessionId: string) => Effect.Effect<string | null>
    readonly setAccountId: (sessionId: string, accountId: string | null) => Effect.Effect<void>
    readonly parkProvider: (parked: ParkedProvider) => Effect.Effect<void>
    readonly findParked: (
      sessionId: string,
      provider: AgentProvider,
      accountId: string | null,
    ) => Effect.Effect<Option.Option<ParkedProvider>>
    readonly getPendingHandoff: (sessionId: string) => Effect.Effect<string | null>
    readonly setPendingHandoff: (
      sessionId: string,
      text: string | null,
      source?: HandoffSource | undefined,
    ) => Effect.Effect<void>
    readonly getPendingHandoffSource: (sessionId: string) => Effect.Effect<HandoffSource | null>
    readonly hasProviderSwitch: (sessionId: string) => Effect.Effect<boolean>
    readonly getUsage: (sessionId: string) => Effect.Effect<SessionUsage>
    readonly setUsage: (sessionId: string, usage: SessionUsage) => Effect.Effect<void>
    readonly insertMessage: (message: ChatMessage, raw: unknown) => Effect.Effect<void>
    readonly deleteMessage: (sessionId: string, messageId: string) => Effect.Effect<void>
    readonly updateMessage: (message: ChatMessage) => Effect.Effect<void>
    readonly unsentSwitch: (
      sessionId: string,
    ) => Effect.Effect<
      | (ChatMessage & { readonly content: Extract<MessageContent, { _tag: "provider_switch" }> })
      | undefined
    >
    readonly latestMessage: (
      sessionId: string,
      role: "user" | "provider_switch",
    ) => Effect.Effect<ChatMessage | undefined>
    readonly lastMessage: (
      sessionId: string,
      roles?: ReadonlyArray<MessageContent["_tag"]>,
    ) => Effect.Effect<ChatMessage | undefined>
    readonly countMessages: (sessionId: string, role: "user") => Effect.Effect<number>
    /** How often a restart cut this thread off since a turn ended or the human last wrote. */
    readonly restartsInARow: (sessionId: string) => Effect.Effect<number>
    readonly lastAgentMessage: (sessionId: string) => Effect.Effect<ChatMessage | undefined>
    readonly listMessages: (sessionId: string) => Effect.Effect<ReadonlyArray<ChatMessage>>
    readonly transcriptPage: (
      sessionId: string,
      before?: string | undefined,
    ) => Effect.Effect<TranscriptPage>
    readonly insertToolCall: (toolCall: ToolCall) => Effect.Effect<void>
    readonly finishToolCall: (
      sessionId: string,
      toolUseId: string,
      changes: {
        readonly status: ToolCallStatus
        readonly output: ToolResult
        readonly structuredOutput: unknown
        readonly finishedAt: string
      },
    ) => Effect.Effect<Option.Option<ToolCall>>
    readonly getToolCall: (
      sessionId: string,
      toolUseId: string,
    ) => Effect.Effect<Option.Option<ToolCall>>
    readonly listToolCalls: (sessionId: string) => Effect.Effect<ReadonlyArray<ToolCall>>
    readonly todos: (sessionId: string) => Effect.Effect<TodoList | null>
    readonly insertAttachment: (
      sessionId: string,
      attachment: Attachment,
      createdAt: string,
    ) => Effect.Effect<void>
    readonly getAttachment: (
      sessionId: string,
      attachmentId: string,
    ) => Effect.Effect<Option.Option<Attachment>>
    readonly rawBefore: (
      sessionId: string,
      messageId: string | undefined,
      limit: number,
    ) => Effect.Effect<ReadonlyArray<RawMessage>>
    readonly insertCopies: (
      messages: ReadonlyArray<ChatMessage>,
      toolCalls: ReadonlyArray<ToolCall>,
    ) => Effect.Effect<void>
    readonly truncateFrom: (
      sessionId: string,
      messageId: string,
    ) => Effect.Effect<ReadonlyArray<ChatMessage>>
    readonly forgetParked: (sessionId: string) => Effect.Effect<void>
    readonly setGroupBase: (sessionId: string, base: string) => Effect.Effect<void>
    readonly listGroup: (
      groupId: string,
    ) => Effect.Effect<{ readonly sessions: ReadonlyArray<Session>; readonly base: string | null }>
    readonly search: (options: {
      readonly query: string
      readonly projectIds?: ReadonlyArray<string> | undefined
      readonly searchId?: string | undefined
      readonly limit?: number | undefined
    }) => Effect.Effect<ReadonlyArray<MessageHit>>
    readonly pruneSearch: Effect.Effect<void>
    readonly getPendingFork: (sessionId: string) => Effect.Effect<string | null>
    readonly setPendingFork: (sessionId: string, at: string | null) => Effect.Effect<void>
  }
>()("humanity/SessionRepo") {
  static readonly layer = Layer.effect(
    SessionRepo,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const findSession = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: SessionRow,
        execute: (id) => sql`SELECT * FROM sessions WHERE id = ${id}`,
      })
      const findByProject = SqlSchema.findAll({
        Request: Schema.String,
        Result: SessionRow,
        execute: (projectId) =>
          sql`SELECT * FROM sessions WHERE project_id = ${projectId} ORDER BY created_at DESC, rowid DESC`,
      })
      const findLive = SqlSchema.findAll({
        Request: Schema.Void,
        Result: SessionRow,
        execute: () =>
          sql`SELECT * FROM sessions WHERE status <> 'ended' AND archived_at IS NULL ORDER BY updated_at DESC, rowid DESC`,
      })
      const findAll = SqlSchema.findAll({
        Request: Schema.Void,
        Result: SessionRow,
        execute: () => sql`SELECT * FROM sessions ORDER BY updated_at DESC, rowid DESC`,
      })
      const findByStatus = SqlSchema.findAll({
        Request: Schema.Array(Schema.String),
        Result: SessionRow,
        execute: (statuses) => sql`SELECT * FROM sessions WHERE ${sql.in("status", statuses)}`,
      })
      const latest = SqlSchema.findOneOption({
        Request: Schema.Struct({ sessionId: Schema.String, role: Schema.String }),
        Result: MessageRow,
        execute: ({
          sessionId,
          role,
        }) => sql`SELECT id, session_id, normalized_json, created_at FROM messages
          WHERE session_id = ${sessionId} AND role = ${role}
          ORDER BY rowid DESC LIMIT 1`,
      })
      const latestOf = SqlSchema.findOneOption({
        Request: Schema.Struct({
          sessionId: Schema.String,
          roles: Schema.UndefinedOr(Schema.Array(Schema.String)),
        }),
        Result: MessageRow,
        execute: ({
          sessionId,
          roles,
        }) => sql`SELECT id, session_id, normalized_json, created_at FROM messages
          WHERE session_id = ${sessionId} ${roles === undefined ? sql.literal("") : sql`AND ${sql.in("role", roles)}`}
          ORDER BY rowid DESC LIMIT 1`,
      })
      const latestAgentReply = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: MessageRow,
        execute: (sessionId) => sql`SELECT id, session_id, normalized_json, created_at FROM messages
          WHERE session_id = ${sessionId} AND role = 'assistant'
            AND json_extract(normalized_json, '$.parentToolUseId') IS NULL
            AND EXISTS (
              SELECT 1 FROM json_each(normalized_json, '$.blocks') block
              WHERE json_extract(block.value, '$._tag') = 'text'
                AND trim(json_extract(block.value, '$.text'), char(9, 10, 13, 32)) <> ''
            )
          ORDER BY rowid DESC LIMIT 1`,
      })
      const lastSwitch = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: MessageRow,
        execute: (sessionId) => sql`SELECT id, session_id, normalized_json, created_at FROM messages
          WHERE session_id = ${sessionId} AND role = 'provider_switch'
            AND rowid > COALESCE((SELECT MAX(rowid) FROM messages WHERE session_id = ${sessionId} AND role = 'user'),0)
          ORDER BY rowid DESC LIMIT 1`,
      })
      const findMessages = SqlSchema.findAll({
        Request: Schema.String,
        Result: MessageRow,
        execute: (sessionId) =>
          sql`SELECT id, session_id, normalized_json, created_at FROM messages WHERE session_id = ${sessionId} ORDER BY rowid`,
      })
      const findToolCalls = SqlSchema.findAll({
        Request: Schema.String,
        Result: ToolCallRow,
        execute: (sessionId) =>
          sql`SELECT * FROM tool_calls WHERE session_id = ${sessionId} ORDER BY rowid`,
      })
      const findTodoCalls = SqlSchema.findAll({
        Request: Schema.String,
        Result: ToolCallRow,
        execute: (sessionId) =>
          sql`SELECT * FROM tool_calls WHERE session_id = ${sessionId} AND parent_tool_use_id IS NULL AND ${sql.in("tool_name", TODO_TOOLS)} ORDER BY rowid`,
      })
      const findMessagePage = SqlSchema.findAll({
        Request: Schema.Struct({
          sessionId: Schema.String,
          before: Schema.NullOr(Schema.String),
          limit: Schema.Number,
        }),
        Result: MessageRow,
        execute: ({ sessionId, before, limit }) =>
          before === null
            ? sql`SELECT id, session_id, normalized_json, created_at FROM messages WHERE session_id = ${sessionId} ORDER BY rowid DESC LIMIT ${limit}`
            : sql`SELECT id, session_id, normalized_json, created_at FROM messages WHERE session_id = ${sessionId} AND rowid < (SELECT rowid FROM messages WHERE id = ${before} AND session_id = ${sessionId}) ORDER BY rowid DESC LIMIT ${limit}`,
      })
      const findToolCallsOf = SqlSchema.findAll({
        Request: Schema.Struct({
          sessionId: Schema.String,
          toolUseIds: Schema.Array(Schema.String),
        }),
        Result: ToolCallRow,
        execute: ({ sessionId, toolUseIds }) =>
          sql`SELECT * FROM tool_calls WHERE session_id = ${sessionId} AND ${sql.in("tool_use_id", toolUseIds)} ORDER BY rowid`,
      })
      const findToolCall = SqlSchema.findOneOption({
        Request: Schema.Struct({ sessionId: Schema.String, toolUseId: Schema.String }),
        Result: ToolCallRow,
        execute: ({ sessionId, toolUseId }) =>
          sql`SELECT * FROM tool_calls WHERE session_id = ${sessionId} AND tool_use_id = ${toolUseId}`,
      })
      const encodeMessage = Schema.encodeEffect(MessageJson)
      const encodeOutput = Schema.encodeEffect(ToolOutputJson)

      const insert = (session: Session) =>
        sql`
          INSERT INTO sessions ${sql.insert({
            id: session.id,
            project_id: session.projectId,
            provider: session.provider,
            sdk_session_id: session.sdkSessionId,
            title: session.title,
            branch: session.branch,
            worktree_path: session.worktreePath,
            in_worktree: session.inWorktree ? 1 : 0,
            model: session.model,
            effort: session.effort,
            autonomy: session.autonomy,
            after_plan: session.afterPlan ?? null,
            status: session.status,
            origin: session.origin,
            parent_session_id: session.parentId ?? null,
            relation: session.relation ?? null,
            forked_at_message_id: session.forkedAtMessageId ?? null,
            group_id: session.groupId ?? null,
            sidebar_group_id: session.sidebarGroupId ?? null,
            created_at: session.createdAt,
            updated_at: session.updatedAt,
          })}
        `.pipe(
          Effect.andThen(() =>
            session.status === "ended"
              ? Effect.void
              : Effect.asVoid(sql`
                  INSERT INTO status_spans (session_id, project_id, status, started_at)
                  VALUES (${session.id}, ${session.projectId}, ${session.status}, ${session.createdAt})
                `),
          ),
          Effect.asVoid,
          Effect.orDie,
        )

      const get = (sessionId: string) =>
        findSession(sessionId).pipe(Effect.map(Option.map(toSession)), Effect.orDie)

      const listByProject = (projectId: string) =>
        findByProject(projectId).pipe(
          Effect.map((rows) => rows.map(toSession)),
          Effect.orDie,
        )

      const listAll = findAll().pipe(
        Effect.map((rows) => rows.map(toSession)),
        Effect.orDie,
      )

      const listByStatus = (statuses: ReadonlyArray<SessionStatus>) =>
        statuses.length === 0
          ? Effect.succeed([])
          : findByStatus(statuses).pipe(
              Effect.map((rows) => rows.map(toSession)),
              Effect.orDie,
            )

      const update = (
        sessionId: string,
        changes: {
          readonly status?: SessionStatus
          readonly provider?: AgentProvider
          readonly sdkSessionId?: string | null
          readonly autonomy?: Autonomy
          readonly afterPlan?: Autonomy | null
          readonly model?: string | null
          readonly effort?: ReasoningEffort | null
          readonly branch?: string
          readonly worktree?: {
            readonly branch: string
            readonly path: string
            readonly shared?: boolean
          }
          readonly detachImport?: true
          readonly pinnedAt?: string | null
          readonly archivedAt?: string | null
          readonly sidebarGroupId?: string | null
          readonly title?: { readonly text: string; readonly renamedAt: string }
          readonly unreadAt?: string | null
          readonly cli?: { readonly since: string | null; readonly cursor: string | null }
          readonly updatedAt: string
        },
      ) =>
        Effect.gen(function* () {
          if (changes.status !== undefined) yield* moveSpan(sessionId, changes.status)
          yield* updateRow(sessionId, changes)
        })

      const moveSpan = (sessionId: string, status: SessionStatus) =>
        Effect.gen(function* () {
          const at = new Date().toISOString()
          const [open] = yield* sql<{ readonly status: string }>`
            SELECT status FROM status_spans WHERE session_id = ${sessionId} AND ended_at IS NULL
            ORDER BY id DESC LIMIT 1
          `
          if (open?.status === status) return
          yield* sql`
            UPDATE status_spans SET ended_at = ${at}
            WHERE session_id = ${sessionId} AND ended_at IS NULL
          `
          if (status === "ended") return
          yield* sql`
            INSERT INTO status_spans (session_id, project_id, status, started_at)
            SELECT id, project_id, ${status}, ${at} FROM sessions WHERE id = ${sessionId}
          `
        }).pipe(Effect.orDie)

      const closeStaleSpans = (sessionIds: ReadonlyArray<string>) =>
        sessionIds.length === 0
          ? Effect.void
          : sql`
              UPDATE status_spans SET ended_at = MAX(started_at, COALESCE(
                (SELECT MAX(m.created_at) FROM messages m WHERE m.session_id = status_spans.session_id),
                started_at
              ))
              WHERE ended_at IS NULL AND session_id IN ${sql.in(sessionIds)}
            `.pipe(Effect.asVoid, Effect.orDie)

      const SpanTotals = Schema.Struct({
        session_id: Schema.String,
        status: SessionStatus,
        ms: Schema.Number,
      })
      const toTimes = (rows: ReadonlyArray<typeof SpanTotals.Type>) => {
        const times = new Map<string, { workingMs: number; waitingMs: number; idleMs: number }>()
        for (const row of rows) {
          const kind = timeKindOf(row.status)
          if (kind === undefined) continue
          const time = times.get(row.session_id) ?? { workingMs: 0, waitingMs: 0, idleMs: 0 }
          if (kind === "working") time.workingMs += row.ms
          else if (kind === "waiting") time.waitingMs += row.ms
          else time.idleMs += row.ms
          times.set(row.session_id, time)
        }
        return times
      }
      const spanTotals = SqlSchema.findAll({
        Request: Schema.Struct({
          from: Schema.String,
          to: Schema.String,
          sessionId: Schema.NullOr(Schema.String),
        }),
        Result: SpanTotals,
        execute: ({ from, to, sessionId }) => sql`
          SELECT session_id, status, SUM(MAX(0,
            (julianday(MIN(COALESCE(ended_at, ${to}), ${to})) - julianday(MAX(started_at, ${from})))
            * 86400000
          )) AS ms
          FROM status_spans
          WHERE started_at < ${to} AND COALESCE(ended_at, ${to}) > ${from}
          ${sessionId === null ? sql`` : sql`AND session_id = ${sessionId}`}
          GROUP BY session_id, status
        `,
      })
      const timeSpent = (sessionId: string, now: string) =>
        spanTotals({ from: "0000", to: now, sessionId }).pipe(
          Effect.map((rows) => toTimes(rows).get(sessionId) ?? NO_TIME_SPENT),
          Effect.orDie,
        )
      const timeInRange = (range: { readonly from: string; readonly to: string }) =>
        spanTotals({ ...range, sessionId: null }).pipe(
          Effect.map((rows) =>
            [...toTimes(rows)].map(([sessionId, time]): ThreadTimeSpent => ({
              sessionId: SessionId.make(sessionId),
              time: {
                workingMs: Math.round(time.workingMs),
                waitingMs: Math.round(time.waitingMs),
                idleMs: Math.round(time.idleMs),
              },
            })),
          ),
          Effect.orDie,
        )

      const SidebarGroupRow = Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        parent_id: Schema.NullOr(Schema.String),
        position: Schema.Number,
        created_at: Schema.String,
      })
      const toSidebarGroup = (row: typeof SidebarGroupRow.Type): SidebarGroup => ({
        id: row.id,
        name: row.name,
        parentId: row.parent_id,
        position: row.position,
        createdAt: row.created_at,
      })

      const sidebarGroups = SqlSchema.findAll({
        Request: Schema.Void,
        Result: SidebarGroupRow,
        execute: () => sql`SELECT * FROM sidebar_groups ORDER BY position, created_at`,
      })(undefined).pipe(
        Effect.map((rows) => rows.map(toSidebarGroup)),
        Effect.orDie,
      )

      const addSidebarGroup = (group: {
        readonly id: string
        readonly name: string
        readonly parentId: string | null
        readonly createdAt: string
      }) =>
        Effect.gen(function* () {
          const [last] = yield* sql<{ readonly position: number | null }>`
            SELECT MAX(position) AS position FROM sidebar_groups
            WHERE parent_id IS ${group.parentId}
          `
          const position = (last?.position ?? -1) + 1
          yield* sql`
            INSERT INTO sidebar_groups ${sql.insert({
              id: group.id,
              name: group.name,
              parent_id: group.parentId,
              position,
              created_at: group.createdAt,
            })}
          `
          return { ...group, position } satisfies SidebarGroup
        }).pipe(Effect.orDie)

      const renameSidebarGroup = (groupId: string, name: string) =>
        sql`UPDATE sidebar_groups SET name = ${name} WHERE id = ${groupId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        )

      const removeSidebarGroup = (group: SidebarGroup) =>
        Effect.gen(function* () {
          yield* sql`
            UPDATE sidebar_groups SET parent_id = ${group.parentId} WHERE parent_id = ${group.id}
          `
          yield* sql`
            UPDATE sessions SET sidebar_group_id = ${group.parentId}
            WHERE sidebar_group_id = ${group.id}
          `
          yield* sql`DELETE FROM sidebar_groups WHERE id = ${group.id}`
        }).pipe(sql.withTransaction, Effect.orDie)

      const remove = (sessionId: string) =>
        Effect.gen(function* () {
          yield* unindexSession(sql, sessionId)
          yield* sql`DELETE FROM terminal_commands WHERE session_id = ${sessionId}`
          yield* sql`DELETE FROM sessions WHERE id = ${sessionId}`
        }).pipe(sql.withTransaction, Effect.orDie)

      const archivedFor = (sessionId: string) =>
        sql<{ readonly url: string | null; readonly asked: string | null }>`
          SELECT archived_for AS url,
            (SELECT MAX(created_at) FROM messages WHERE session_id = sessions.id AND role = 'user')
              AS asked
          FROM sessions WHERE id = ${sessionId}
        `.pipe(
          Effect.map(([row]) => ({ url: row?.url ?? null, lastAskedAt: row?.asked ?? null })),
          Effect.orDie,
        )

      const setArchivedFor = (sessionId: string, url: string) =>
        sql`UPDATE sessions SET archived_for = ${url} WHERE id = ${sessionId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        )

      const getNotes = (sessionId: string) =>
        sql<{ readonly text: string; readonly updated_at: string }>`
          SELECT text, updated_at FROM session_notes WHERE session_id = ${sessionId}
        `.pipe(
          Effect.map(([row]): SessionNotes =>
            row === undefined
              ? { text: "", updatedAt: null }
              : { text: row.text, updatedAt: row.updated_at },
          ),
          Effect.orDie,
        )
      const setNotes = (sessionId: string, text: string, at: string) =>
        (text === ""
          ? sql`DELETE FROM session_notes WHERE session_id = ${sessionId}`
          : sql`
              INSERT INTO session_notes (session_id, text, updated_at)
              VALUES (${sessionId}, ${text}, ${at})
              ON CONFLICT(session_id) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at
            `
        ).pipe(Effect.as<SessionNotes>({ text, updatedAt: text === "" ? null : at }), Effect.orDie)

      const updateRow = (sessionId: string, changes: Parameters<typeof update>[1]) =>
        sql`
          UPDATE sessions SET ${sql.update({
            updated_at: changes.updatedAt,
            ...(changes.pinnedAt === undefined ? {} : { pinned_at: changes.pinnedAt }),
            ...(changes.archivedAt === undefined ? {} : { archived_at: changes.archivedAt }),
            ...(changes.title === undefined
              ? {}
              : { title: changes.title.text, renamed_at: changes.title.renamedAt }),
            ...(changes.unreadAt === undefined ? {} : { unread_at: changes.unreadAt }),
            ...(changes.cli === undefined
              ? {}
              : { cli_since: changes.cli.since, cli_cursor: changes.cli.cursor }),
            ...(changes.sidebarGroupId === undefined
              ? {}
              : { sidebar_group_id: changes.sidebarGroupId }),
            ...(changes.detachImport === undefined ? {} : { import_mtime: null }),
            ...(changes.status === undefined ? {} : { status: changes.status }),
            ...(changes.provider === undefined ? {} : { provider: changes.provider }),
            ...(changes.sdkSessionId === undefined ? {} : { sdk_session_id: changes.sdkSessionId }),
            ...(changes.autonomy === undefined ? {} : { autonomy: changes.autonomy }),
            ...(changes.afterPlan === undefined ? {} : { after_plan: changes.afterPlan }),
            ...(changes.model === undefined ? {} : { model: changes.model }),
            ...(changes.effort === undefined ? {} : { effort: changes.effort }),
            ...(changes.branch === undefined ? {} : { branch: changes.branch }),
            ...(changes.worktree === undefined
              ? {}
              : {
                  branch: changes.worktree.branch,
                  worktree_path: changes.worktree.path,
                  in_worktree: changes.worktree.shared === true ? 0 : 1,
                }),
          })}
          WHERE id = ${sessionId}
        `.pipe(Effect.asVoid, Effect.orDie)

      const getCliCursor = (sessionId: string) =>
        sql<{ readonly cli_cursor: string | null }>`
          SELECT cli_cursor FROM sessions WHERE id = ${sessionId}
        `.pipe(
          Effect.map(([row]) => row?.cli_cursor ?? null),
          Effect.orDie,
        )

      const setCliCursor = (sessionId: string, cursor: string) =>
        sql`UPDATE sessions SET cli_cursor = ${cursor} WHERE id = ${sessionId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        )

      const markTurnUnread = (sessionId: string, at: string) =>
        sql`
          UPDATE sessions SET unread_at = ${at} WHERE id = ${sessionId} AND status = 'running'
        `.pipe(Effect.asVoid, Effect.orDie)

      const findUsage = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: UsageRow,
        execute: (id) => sql`SELECT usage_json FROM sessions WHERE id = ${id}`,
      })
      const decodeUsage = Schema.decodeUnknownOption(UsageJson)
      const encodeUsage = Schema.encodeEffect(UsageJson)

      const getUsage = (sessionId: string) =>
        findUsage(sessionId).pipe(
          Effect.map((row) =>
            row.pipe(
              Option.flatMap(({ usage_json }) => decodeUsage(usage_json)),
              Option.getOrElse(() => NO_USAGE),
            ),
          ),
          Effect.orDie,
        )

      const setUsage = (sessionId: string, usage: SessionUsage) =>
        Effect.gen(function* () {
          const json = yield* encodeUsage(usage)
          yield* sql`UPDATE sessions SET usage_json = ${json} WHERE id = ${sessionId}`
        }).pipe(Effect.orDie)

      const findAccountId = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Schema.Struct({ account_id: Schema.NullOr(Schema.String) }),
        execute: (id) => sql`SELECT account_id FROM sessions WHERE id = ${id}`,
      })

      const findPresetRow = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Schema.Struct({ preset_json: Schema.NullOr(Schema.fromJsonString(Preset)) }),
        execute: (id) => sql`SELECT preset_json FROM sessions WHERE id = ${id}`,
      })

      const getPreset = (sessionId: string) =>
        findPresetRow(sessionId).pipe(
          Effect.map((row) => (Option.isSome(row) ? row.value.preset_json : null)),
          Effect.orDie,
        )

      const setPreset = (sessionId: string, preset: Preset) =>
        sql`
          UPDATE sessions SET preset_json = ${JSON.stringify(preset)} WHERE id = ${sessionId}
        `.pipe(Effect.asVoid, Effect.orDie)

      const getAccountId = (sessionId: string) =>
        findAccountId(sessionId).pipe(
          Effect.map((row) => (Option.isSome(row) ? row.value.account_id : null)),
          Effect.orDie,
        )

      const setAccountId = (sessionId: string, accountId: string | null) =>
        sql`UPDATE sessions SET account_id = ${accountId} WHERE id = ${sessionId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        )

      const findParkedRow = SqlSchema.findOneOption({
        Request: Schema.Struct({
          sessionId: Schema.String,
          provider: Schema.String,
          accountKey: Schema.String,
        }),
        Result: ParkedRow,
        execute: ({ sessionId, provider, accountKey: key }) =>
          sql`SELECT * FROM session_providers WHERE session_id = ${sessionId} AND provider = ${provider} AND account_key = ${key}`,
      })

      const parkProvider = (parked: ParkedProvider) =>
        sql`
          INSERT INTO session_providers ${sql.insert({
            session_id: parked.sessionId,
            provider: parked.provider,
            account_key: accountKey(parked.accountId),
            sdk_session_id: parked.sdkSessionId,
            cwd: parked.cwd,
            seen_entries: parked.seenEntries,
            parked_at: parked.parkedAt,
          })}
          ON CONFLICT (session_id, provider, account_key) DO UPDATE SET
            sdk_session_id = excluded.sdk_session_id,
            cwd = excluded.cwd,
            seen_entries = excluded.seen_entries,
            parked_at = excluded.parked_at
        `.pipe(Effect.asVoid, Effect.orDie)

      const findParked = (sessionId: string, provider: AgentProvider, accountId: string | null) =>
        findParkedRow({ sessionId, provider, accountKey: accountKey(accountId) }).pipe(
          Effect.map(
            Option.map((row): ParkedProvider => ({
              sessionId: row.session_id,
              provider: row.provider,
              accountId: row.account_key === "" ? null : row.account_key,
              sdkSessionId: row.sdk_session_id,
              cwd: row.cwd,
              seenEntries: row.seen_entries,
              parkedAt: row.parked_at,
            })),
          ),
          Effect.orDie,
        )

      const findPendingHandoff = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Schema.Struct({ pending_handoff: Schema.NullOr(Schema.String) }),
        execute: (id) => sql`SELECT pending_handoff FROM sessions WHERE id = ${id}`,
      })

      const getPendingHandoff = (sessionId: string) =>
        findPendingHandoff(sessionId).pipe(
          Effect.map((row) => (Option.isSome(row) ? row.value.pending_handoff : null)),
          Effect.orDie,
        )

      const setPendingHandoff = (
        sessionId: string,
        text: string | null,
        source?: HandoffSource | undefined,
      ) => {
        const encoded =
          text === null || source === undefined
            ? null
            : JSON.stringify(Schema.encodeSync(HandoffSourceJson)(source))
        return sql`UPDATE sessions SET pending_handoff = ${text}, pending_handoff_source = ${encoded} WHERE id = ${sessionId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        )
      }

      const findPendingHandoffSource = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Schema.Struct({ pending_handoff_source: Schema.NullOr(Schema.String) }),
        execute: (id) => sql`SELECT pending_handoff_source FROM sessions WHERE id = ${id}`,
      })

      const getPendingHandoffSource = (sessionId: string) =>
        findPendingHandoffSource(sessionId).pipe(
          Effect.map((row) => {
            const raw = Option.isSome(row) ? row.value.pending_handoff_source : null
            if (raw === null) return null
            try {
              return Schema.decodeUnknownSync(HandoffSourceJson)(JSON.parse(raw))
            } catch {
              return null
            }
          }),
          Effect.orDie,
        )

      const findSwitch = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Schema.Struct({ id: Schema.String }),
        execute: (id) =>
          sql`SELECT id FROM messages WHERE session_id = ${id} AND role = 'provider_switch' LIMIT 1`,
      })

      const hasProviderSwitch = (sessionId: string) =>
        findSwitch(sessionId).pipe(Effect.map(Option.isSome), Effect.orDie)

      const findAttachment = SqlSchema.findOneOption({
        Request: Schema.Struct({ sessionId: Schema.String, attachmentId: Schema.String }),
        Result: AttachmentRow,
        execute: ({ sessionId, attachmentId }) =>
          sql`SELECT id, name, kind, media_type, size FROM attachments WHERE id = ${attachmentId} AND session_id = ${sessionId}`,
      })

      const insertAttachment = (sessionId: string, attachment: Attachment, createdAt: string) =>
        sql`
          INSERT INTO attachments ${sql.insert({
            id: attachment.id,
            session_id: sessionId,
            name: attachment.name,
            kind: attachment.kind,
            media_type: attachment.mediaType,
            size: attachment.size,
            created_at: createdAt,
          })}
        `.pipe(Effect.asVoid, Effect.orDie)

      const getAttachment = (sessionId: string, attachmentId: string) =>
        findAttachment({ sessionId, attachmentId }).pipe(
          Effect.map(Option.map(toAttachment)),
          Effect.orDie,
        )

      const insertMessage = (message: ChatMessage, raw: unknown) =>
        Effect.gen(function* () {
          const normalized = yield* encodeMessage(message.content)
          const compacted = raw === undefined ? undefined : compactRawAnchor(raw)
          yield* sql`
            INSERT INTO messages ${sql.insert({
              id: message.id,
              session_id: message.sessionId,
              role: message.content._tag,
              normalized_json: normalized,
              raw_json: compacted === undefined ? null : safeJson(compacted),
              created_at: message.createdAt,
            })}
          `
          yield* indexMessage(sql, message)
        }).pipe(Effect.orDie)

      const updateMessage = (message: ChatMessage) =>
        Effect.gen(function* () {
          const normalized = yield* encodeMessage(message.content)
          yield* sql`
            UPDATE messages SET ${sql.update({
              role: message.content._tag,
              normalized_json: normalized,
            })}
            WHERE session_id = ${message.sessionId} AND id = ${message.id}
          `
          yield* unindexMessages(sql, message.sessionId, [message.id])
          yield* indexMessage(sql, message)
        }).pipe(Effect.orDie)

      const deleteMessage = (sessionId: string, messageId: string) =>
        sql`DELETE FROM messages WHERE session_id = ${sessionId} AND id = ${messageId}`.pipe(
          Effect.andThen(unindexMessages(sql, sessionId, [messageId])),
          Effect.asVoid,
          Effect.orDie,
        )

      const toMessage = (row: typeof MessageRow.Type): ChatMessage => ({
        id: row.id,
        sessionId: row.session_id,
        content: row.normalized_json,
        createdAt: row.created_at,
      })

      const listMessages = (sessionId: string) =>
        findMessages(sessionId).pipe(
          Effect.map((rows) => rows.map(toMessage)),
          Effect.orDie,
        )

      const transcriptPage = (sessionId: string, before?: string | undefined) =>
        Effect.gen(function* () {
          const rows = yield* findMessagePage({
            sessionId,
            before: before ?? null,
            limit: TRANSCRIPT_PAGE_SIZE + 1,
          })
          const messages = rows.slice(0, TRANSCRIPT_PAGE_SIZE).reverse().map(toMessage)
          const toolUseIds = toolUseIdsOf(messages)
          const toolCalls = yield* Effect.forEach(chunksOf(toolUseIds, 500), (chunk) =>
            findToolCallsOf({ sessionId, toolUseIds: chunk }),
          )
          return {
            messages,
            toolCalls: toolCalls.flat().map(toToolCall),
            hasEarlier: rows.length > TRANSCRIPT_PAGE_SIZE,
          }
        }).pipe(Effect.orDie)

      const insertToolCall = (toolCall: ToolCall) =>
        sql`
          INSERT INTO tool_calls ${sql.insert({
            id: toolCall.id,
            session_id: toolCall.sessionId,
            tool_use_id: toolCall.toolUseId,
            tool_name: toolCall.toolName,
            input_json: safeJson(toolCall.input),
            output_json: null,
            parent_tool_use_id: toolCall.parentToolUseId ?? null,
            status: toolCall.status,
            started_at: toolCall.startedAt,
            finished_at: null,
          })}
          ON CONFLICT (session_id, tool_use_id) DO NOTHING
        `.pipe(Effect.asVoid, Effect.orDie)

      const getToolCall = (sessionId: string, toolUseId: string) =>
        findToolCall({ sessionId, toolUseId }).pipe(
          Effect.map(Option.map(toToolCall)),
          Effect.orDie,
        )

      const finishToolCall = (
        sessionId: string,
        toolUseId: string,
        changes: {
          readonly status: ToolCallStatus
          readonly output: ToolResult
          readonly structuredOutput: unknown
          readonly finishedAt: string
        },
      ) =>
        Effect.gen(function* () {
          const output = yield* encodeOutput({
            result: changes.output,
            ...(changes.structuredOutput === undefined
              ? {}
              : { structured: changes.structuredOutput }),
          }).pipe(Effect.catch(() => encodeOutput({ result: changes.output })))
          yield* sql`
            UPDATE tool_calls SET ${sql.update({
              status: changes.status,
              output_json: output,
              finished_at: changes.finishedAt,
            })}
            WHERE session_id = ${sessionId} AND tool_use_id = ${toolUseId}
          `
          return yield* getToolCall(sessionId, toolUseId)
        }).pipe(Effect.orDie)

      const listToolCalls = (sessionId: string) =>
        findToolCalls(sessionId).pipe(
          Effect.map((rows) => rows.map(toToolCall)),
          Effect.orDie,
        )

      const todos = (sessionId: string) =>
        findTodoCalls(sessionId).pipe(
          Effect.map((rows) => todoListOf(rows.map(toToolCall))),
          Effect.orDie,
        )

      const findImportIndex = SqlSchema.findAll({
        Request: Schema.Void,
        Result: ImportIndexRow,
        execute: () => sql`SELECT id, sdk_session_id, import_source_id, import_mtime FROM sessions`,
      })

      const importIndex = findImportIndex().pipe(
        Effect.map((rows): ImportIndex => {
          const bySource = new Map<string, { sessionId: SessionId; mtime: number | null }>()
          const sdkSessionIds = new Set<string>()
          for (const row of rows) {
            if (row.sdk_session_id !== null) sdkSessionIds.add(row.sdk_session_id)
            if (row.import_source_id !== null) {
              bySource.set(row.import_source_id, { sessionId: row.id, mtime: row.import_mtime })
            }
          }
          return { bySource, sdkSessionIds }
        }),
        Effect.orDie,
      )

      const findImportMtime = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Schema.Struct({ import_mtime: Schema.NullOr(Schema.Number) }),
        execute: (id) => sql`SELECT import_mtime FROM sessions WHERE id = ${id}`,
      })

      const writeImportedMessages = (sessionId: string, messages: ImportedThreadRows["messages"]) =>
        Effect.gen(function* () {
          const stored = yield* sql<{
            readonly id: string
            readonly normalized_json: string
            readonly created_at: string
          }>`SELECT id, normalized_json, created_at FROM messages WHERE session_id = ${sessionId} ORDER BY rowid`
          let kept = 0
          for (const { message } of messages) {
            const row = stored[kept]
            if (
              row === undefined ||
              row.id !== message.id ||
              row.created_at !== message.createdAt ||
              row.normalized_json !== (yield* encodeMessage(message.content))
            ) {
              break
            }
            kept += 1
          }
          const outdated = stored.slice(kept).map((row) => row.id)
          for (const chunk of chunksOf(outdated, 500)) {
            yield* sql`DELETE FROM messages WHERE session_id = ${sessionId} AND ${sql.in("id", chunk)}`
          }
          yield* unindexMessages(sql, sessionId, outdated)
          for (const { message, raw } of messages.slice(kept)) yield* insertMessage(message, raw)
        })

      const writeImportedToolCalls = (sessionId: string, toolCalls: ReadonlyArray<ToolCall>) =>
        Effect.gen(function* () {
          const stored = new Map(
            (yield* sql<{
              readonly tool_use_id: string
              readonly tool_name: string
              readonly input_json: string
              readonly output_json: string | null
              readonly parent_tool_use_id: string | null
              readonly status: string
              readonly started_at: string
              readonly finished_at: string | null
            }>`
              SELECT tool_use_id, tool_name, input_json, output_json, parent_tool_use_id, status, started_at, finished_at
              FROM tool_calls WHERE session_id = ${sessionId}
            `).map((row) => [row.tool_use_id, row]),
          )
          for (const toolCall of toolCalls) {
            const row = {
              tool_name: toolCall.toolName,
              input_json: safeJson(toolCall.input),
              output_json:
                toolCall.output === null ? null : yield* encodeOutput({ result: toolCall.output }),
              parent_tool_use_id: toolCall.parentToolUseId ?? null,
              status: toolCall.status,
              started_at: toolCall.startedAt,
              finished_at: toolCall.finishedAt,
            }
            const known = stored.get(toolCall.toolUseId)
            stored.delete(toolCall.toolUseId)
            if (known === undefined) {
              yield* sql`
                INSERT INTO tool_calls ${sql.insert({
                  id: toolCall.id,
                  session_id: toolCall.sessionId,
                  tool_use_id: toolCall.toolUseId,
                  ...row,
                })}
                ON CONFLICT (session_id, tool_use_id) DO NOTHING
              `
            } else if (
              known.tool_name !== row.tool_name ||
              known.input_json !== row.input_json ||
              known.output_json !== row.output_json ||
              known.parent_tool_use_id !== row.parent_tool_use_id ||
              known.status !== row.status ||
              known.started_at !== row.started_at ||
              known.finished_at !== row.finished_at
            ) {
              yield* sql`
                UPDATE tool_calls SET ${sql.update(row)}
                WHERE session_id = ${sessionId} AND tool_use_id = ${toolCall.toolUseId}
              `
            }
          }
          for (const chunk of chunksOf([...stored.keys()], 500)) {
            yield* sql`DELETE FROM tool_calls WHERE session_id = ${sessionId} AND ${sql.in("tool_use_id", chunk)}`
          }
        })

      const writeImported = ({
        session,
        sourceId,
        mtime,
        messages,
        toolCalls,
      }: ImportedThreadRows) =>
        Effect.gen(function* () {
          const existing = yield* findImportMtime(session.id)
          if (Option.isSome(existing) && existing.value.import_mtime === null) return false
          yield* sql`
            INSERT INTO sessions ${sql.insert({
              id: session.id,
              project_id: session.projectId,
              provider: session.provider,
              sdk_session_id: session.sdkSessionId,
              title: session.title,
              branch: session.branch,
              worktree_path: session.worktreePath,
              in_worktree: session.inWorktree ? 1 : 0,
              model: session.model,
              effort: session.effort,
              autonomy: session.autonomy,
              status: session.status,
              origin: session.origin,
              import_source_id: sourceId,
              import_mtime: mtime,
              created_at: session.createdAt,
              updated_at: session.updatedAt,
            })}
            ON CONFLICT (id) DO UPDATE SET
              title = CASE WHEN sessions.renamed_at IS NULL THEN excluded.title ELSE sessions.title END,
              branch = excluded.branch,
              import_mtime = excluded.import_mtime,
              created_at = excluded.created_at,
              updated_at = excluded.updated_at
          `
          yield* writeImportedMessages(session.id, messages)
          yield* writeImportedToolCalls(session.id, toolCalls)
          return true
        }).pipe(sql.withTransaction, Effect.orDie)

      const findRawBefore = SqlSchema.findAll({
        Request: Schema.Struct({
          sessionId: Schema.String,
          messageId: Schema.NullOr(Schema.String),
          limit: Schema.Number,
        }),
        Result: RawRow,
        execute: ({ sessionId, messageId, limit }) =>
          messageId === null
            ? sql`SELECT id, role, raw_json FROM messages WHERE session_id = ${sessionId} ORDER BY rowid DESC LIMIT ${limit}`
            : sql`SELECT id, role, raw_json FROM messages WHERE session_id = ${sessionId} AND rowid < (SELECT rowid FROM messages WHERE id = ${messageId} AND session_id = ${sessionId}) ORDER BY rowid DESC LIMIT ${limit}`,
      })

      const rawBefore = (sessionId: string, messageId: string | undefined, limit: number) =>
        findRawBefore({ sessionId, messageId: messageId ?? null, limit }).pipe(
          Effect.map((rows) =>
            rows.map((row): RawMessage => ({
              id: row.id,
              role: row.role,
              raw: parseRaw(row.raw_json),
            })),
          ),
          Effect.orDie,
        )

      const findFrom = SqlSchema.findAll({
        Request: Schema.Struct({ sessionId: Schema.String, messageId: Schema.String }),
        Result: MessageRow,
        execute: ({ sessionId, messageId }) =>
          sql`SELECT id, session_id, normalized_json, created_at FROM messages WHERE session_id = ${sessionId} AND rowid >= (SELECT rowid FROM messages WHERE id = ${messageId} AND session_id = ${sessionId}) ORDER BY rowid`,
      })

      const truncateFrom = (sessionId: string, messageId: string) =>
        Effect.gen(function* () {
          const removed = (yield* findFrom({ sessionId, messageId })).map(toMessage)
          const toolUseIds = toolUseIdsOf(removed)
          for (const chunk of chunksOf(toolUseIds, 500)) {
            yield* sql`DELETE FROM tool_calls WHERE session_id = ${sessionId} AND ${sql.in("tool_use_id", chunk)}`
          }
          for (const chunk of chunksOf(
            removed.map((message) => message.id),
            500,
          )) {
            yield* sql`DELETE FROM messages WHERE session_id = ${sessionId} AND ${sql.in("id", chunk)}`
          }
          yield* unindexMessages(
            sql,
            sessionId,
            removed.map((message) => message.id),
          )
          return removed
        }).pipe(sql.withTransaction, Effect.orDie)

      const insertCopies = (
        messages: ReadonlyArray<ChatMessage>,
        toolCalls: ReadonlyArray<ToolCall>,
      ) =>
        Effect.gen(function* () {
          for (const message of messages) yield* insertMessage(message, undefined)
          for (const toolCall of toolCalls) {
            const output =
              toolCall.output === null
                ? null
                : yield* encodeOutput({
                    result: toolCall.output,
                    ...(toolCall.structuredOutput === undefined
                      ? {}
                      : { structured: toolCall.structuredOutput }),
                  }).pipe(Effect.catch(() => encodeOutput({ result: toolCall.output! })))
            yield* sql`
              INSERT INTO tool_calls ${sql.insert({
                id: toolCall.id,
                session_id: toolCall.sessionId,
                tool_use_id: toolCall.toolUseId,
                tool_name: toolCall.toolName,
                input_json: safeJson(toolCall.input),
                output_json: output,
                parent_tool_use_id: toolCall.parentToolUseId ?? null,
                status: toolCall.status,
                started_at: toolCall.startedAt,
                finished_at: toolCall.finishedAt,
              })}
              ON CONFLICT (session_id, tool_use_id) DO NOTHING
            `
          }
        }).pipe(sql.withTransaction, Effect.orDie)

      const forgetParked = (sessionId: string) =>
        sql`DELETE FROM session_providers WHERE session_id = ${sessionId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        )

      const findPendingFork = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Schema.Struct({ pending_fork: Schema.NullOr(Schema.String) }),
        execute: (id) => sql`SELECT pending_fork FROM sessions WHERE id = ${id}`,
      })

      const getPendingFork = (sessionId: string) =>
        findPendingFork(sessionId).pipe(
          Effect.map((row) => (Option.isSome(row) ? row.value.pending_fork : null)),
          Effect.orDie,
        )

      const setPendingFork = (sessionId: string, at: string | null) =>
        sql`UPDATE sessions SET pending_fork = ${at} WHERE id = ${sessionId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        )

      const readSearch = yield* makeSearchReader(sql)
      const search = (options: {
        readonly query: string
        readonly projectIds?: ReadonlyArray<string> | undefined
        readonly searchId?: string | undefined
        readonly limit?: number | undefined
      }) => searchMessages(sql, options, readSearch)

      const pruneSearch = pruneOrphans(sql).pipe(Effect.orDie)

      const setGroupBase = (sessionId: string, base: string) =>
        sql`UPDATE sessions SET group_base = ${base} WHERE id = ${sessionId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        )

      const findGroup = SqlSchema.findAll({
        Request: Schema.String,
        Result: Schema.Struct({
          ...SessionRow.fields,
          group_base: Schema.optional(Schema.NullOr(Schema.String)),
        }),
        execute: (groupId) =>
          sql`SELECT * FROM sessions WHERE group_id = ${groupId} ORDER BY created_at, rowid`,
      })

      const listGroup = (groupId: string) =>
        findGroup(groupId).pipe(
          Effect.map((rows) => ({
            sessions: rows.map(toSession),
            base: rows.find((row) => row.group_base != null)?.group_base ?? null,
          })),
          Effect.orDie,
        )

      return SessionRepo.of({
        closeStaleSpans,
        timeSpent,
        timeInRange,
        getNotes,
        setNotes,
        sidebarGroups,
        addSidebarGroup,
        renameSidebarGroup,
        removeSidebarGroup,
        remove,
        archivedFor,
        setArchivedFor,
        markTurnUnread,
        getCliCursor,
        setCliCursor,
        setGroupBase,
        listGroup,
        search,
        pruneSearch,
        getPendingFork,
        setPendingFork,
        rawBefore,
        insertCopies,
        truncateFrom,
        forgetParked,
        insert,
        get,
        listByProject,
        listLive: findLive().pipe(
          Effect.map((rows) => rows.map(toSession)),
          Effect.orDie,
        ),
        listAll,
        listByStatus,
        update,
        importIndex,
        writeImported,
        getPreset,
        setPreset,
        getAccountId,
        setAccountId,
        parkProvider,
        findParked,
        getPendingHandoff,
        setPendingHandoff,
        hasProviderSwitch,
        getUsage,
        setUsage,
        insertMessage,
        deleteMessage,
        updateMessage,
        getPendingHandoffSource,
        unsentSwitch: (sessionId) =>
          lastSwitch(sessionId).pipe(
            Effect.map((row) => {
              if (Option.isNone(row)) return undefined
              const message = toMessage(row.value)
              return message.content._tag === "provider_switch"
                ? { ...message, content: message.content }
                : undefined
            }),
            Effect.orDie,
          ),
        latestMessage: (sessionId, role) =>
          latest({ sessionId, role }).pipe(
            Effect.map(Option.match({ onNone: () => undefined, onSome: toMessage })),
            Effect.orDie,
          ),
        lastMessage: (sessionId, roles) =>
          latestOf({ sessionId, roles }).pipe(
            Effect.map(Option.match({ onNone: () => undefined, onSome: toMessage })),
            Effect.orDie,
          ),
        countMessages: (sessionId, role) =>
          sql<{ readonly count: number }>`
            SELECT COUNT(*) AS count FROM messages WHERE session_id = ${sessionId} AND role = ${role}
          `.pipe(
            Effect.map((rows) => rows[0]?.count ?? 0),
            Effect.orDie,
          ),
        restartsInARow: (sessionId) =>
          sql<{ readonly count: number }>`
            SELECT COUNT(*) AS count FROM messages
            WHERE session_id = ${sessionId} AND role = 'notice'
              AND json_extract(normalized_json, '$.text') = ${RESTART_NOTICE}
              AND rowid > COALESCE((
                SELECT MAX(rowid) FROM messages
                WHERE session_id = ${sessionId}
                  AND (role = 'result'
                    OR (role = 'user' AND json_extract(normalized_json, '$.resumed') IS NULL))
              ), 0)
          `.pipe(
            Effect.map((rows) => rows[0]?.count ?? 0),
            Effect.orDie,
          ),
        lastAgentMessage: (sessionId) =>
          latestAgentReply(sessionId).pipe(
            Effect.map(Option.match({ onNone: () => undefined, onSome: toMessage })),
            Effect.orDie,
          ),
        listMessages,
        transcriptPage,
        insertToolCall,
        finishToolCall,
        getToolCall,
        listToolCalls,
        todos,
        insertAttachment,
        getAttachment,
      })
    }),
  )
}
