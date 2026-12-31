import {
  type Approval,
  ChangeSummary,
  type TranscriptApproval,
  ApprovalAlreadyDecided,
  type ApprovalDecision,
  ApprovalNotFound,
  type Autonomy,
  ChangeId,
  ConfirmationId,
  ConfirmationStatus,
  Hunk,
  type PendingConfirmation,
  PLAN_TOOL,
  type ProposedChange,
  ProposedChangeStatus,
  QUESTION_TOOL,
  QuestionAnswers,
  SecretFinding,
  SessionId,
  SETUP_ASKS,
  TALK_ABOUT_IT_MESSAGE,
} from "@humanity/contracts"
import {
  Context,
  DateTime,
  Deferred,
  Effect,
  Layer,
  Option,
  PubSub,
  Schema,
  Semaphore,
  Stream,
} from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { countChanges } from "@humanity/diff"
import type { PermissionDecision } from "../agent/AgentRunner.ts"
import { planTurnedDown } from "../agent/planTool.ts"
import { SessionEvents } from "./SessionEvents.ts"

interface Waiter {
  readonly sessionId: string
  readonly deferred: Deferred.Deferred<PermissionDecision>
}

const changeColumns = {
  id: ChangeId,
  session_id: SessionId,
  tool_use_id: Schema.String,
  tool_name: Schema.String,
  file_path: Schema.String,
  kind: Schema.Literals(["create", "modify"]),
  hunks_json: Schema.fromJsonString(Schema.Array(Hunk)),
  status: ProposedChangeStatus,
  comment: Schema.NullOr(Schema.String),
  created_at: Schema.String,
  decided_at: Schema.NullOr(Schema.String),
}

const ChangeRow = Schema.Struct({
  ...changeColumns,
  original_content: Schema.String,
  proposed_content: Schema.String,
})

const metadataOf = (row: Omit<typeof ChangeRow.Type, "original_content" | "proposed_content">) => ({
  id: row.id,
  sessionId: row.session_id,
  toolUseId: row.tool_use_id,
  toolName: row.tool_name,
  filePath: row.file_path,
  kind: row.kind,
  status: row.status,
  ...(row.comment === null ? {} : { comment: row.comment }),
  createdAt: row.created_at,
  ...(row.decided_at === null ? {} : { decidedAt: row.decided_at }),
})

const toChange = (row: typeof ChangeRow.Type): ProposedChange => ({
  ...metadataOf(row),
  originalContent: row.original_content,
  proposedContent: row.proposed_content,
  hunks: row.hunks_json,
})
const SummaryRow = Schema.Struct({
  ...changeColumns,
  status: ChangeSummary.fields.status,
  counts_json: Schema.NullOr(
    Schema.fromJsonString(Schema.Struct({ added: Schema.Int, removed: Schema.Int })),
  ),
})

const summaryOf = (change: ProposedChange): TranscriptApproval => {
  if (change.status === "pending") return { _tag: "change", change }
  const { hunks, originalContent: _, proposedContent: __, ...metadata } = change
  return { _tag: "change", change: { ...metadata, status: change.status, ...countChanges(hunks) } }
}

const ConfirmationRow = Schema.Struct({
  id: ConfirmationId,
  session_id: SessionId,
  tool_use_id: Schema.String,
  tool_name: Schema.String,
  input_json: Schema.fromJsonString(Schema.Unknown),
  status: ConfirmationStatus,
  comment: Schema.NullOr(Schema.String),
  answers_json: Schema.NullOr(Schema.fromJsonString(QuestionAnswers)),
  secrets_json: Schema.NullOr(Schema.fromJsonString(Schema.Array(SecretFinding))),
  created_at: Schema.String,
  decided_at: Schema.NullOr(Schema.String),
})

const toConfirmation = (row: typeof ConfirmationRow.Type): PendingConfirmation => ({
  id: row.id,
  sessionId: row.session_id,
  toolUseId: row.tool_use_id,
  toolName: row.tool_name,
  input: row.input_json,
  status: row.status,
  ...(row.comment === null ? {} : { comment: row.comment }),
  ...(row.answers_json === null ? {} : { answers: row.answers_json }),
  ...(row.secrets_json === null ? {} : { secrets: row.secrets_json }),
  createdAt: row.created_at,
  ...(row.decided_at === null ? {} : { decidedAt: row.decided_at }),
})

const asRecord = (input: unknown): Record<string, unknown> =>
  input !== null && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {}

const HunksJson = Schema.fromJsonString(Schema.Array(Hunk))

export const INTERRUPTED_MESSAGE =
  "The session was interrupted before the human decided. Nothing was applied."

export const changeDeniedMessage = (filePath: string, comment: string | undefined): string =>
  comment
    ? `DENIED by the human reviewer: your change to ${filePath} was not applied and the file on disk is unchanged. They said: ${comment}`
    : `DENIED by the human reviewer: your change to ${filePath} was not applied and the file on disk is unchanged. Ask how to proceed if the change is necessary.`

const confirmationDeniedMessage = (toolName: string, comment: string | undefined): string => {
  if (toolName === PLAN_TOOL) return planTurnedDown(comment)
  if (comment) return `DENIED by the human reviewer: ${comment}`
  return toolName === QUESTION_TOOL
    ? TALK_ABOUT_IT_MESSAGE
    : `DENIED by the human reviewer: do not run this ${toolName} call. Ask how to proceed if it is necessary.`
}

export interface DecisionOptions {
  readonly decision: ApprovalDecision
  readonly comment?: string | undefined
  readonly allowForSession?: boolean | undefined
}

export interface ConfirmationOptions extends DecisionOptions {
  readonly answers?: QuestionAnswers | undefined
  readonly startIn?: Autonomy | undefined
  readonly secret?: string | undefined
}

const approvalId = (approval: Approval): string =>
  approval._tag === "change" ? approval.change.id : approval.confirmation.id

const byCreation = (a: TranscriptApproval, b: TranscriptApproval) => {
  const at = (approval: TranscriptApproval) =>
    approval._tag === "change" ? approval.change.createdAt : approval.confirmation.createdAt
  return at(a).localeCompare(at(b))
}

export class ApprovalService extends Context.Service<
  ApprovalService,
  {
    readonly requestChange: (change: ProposedChange) => Effect.Effect<PermissionDecision>
    readonly requestConfirmation: (
      confirmation: PendingConfirmation,
    ) => Effect.Effect<PermissionDecision>
    readonly decideChange: (
      changeId: string,
      options: DecisionOptions,
    ) => Effect.Effect<ProposedChange, ApprovalNotFound | ApprovalAlreadyDecided>
    readonly decideConfirmation: (
      confirmationId: string,
      options: ConfirmationOptions,
    ) => Effect.Effect<PendingConfirmation, ApprovalNotFound | ApprovalAlreadyDecided>
    readonly allowsInSession: (sessionId: string, toolName: string) => boolean
    readonly forgetAllowed: (sessionId: string) => Effect.Effect<void>
    readonly getChange: (id: string) => Effect.Effect<ProposedChange, ApprovalNotFound>
    readonly listForSession: (sessionId: string) => Effect.Effect<ReadonlyArray<TranscriptApproval>>
    readonly pendingCounts: Effect.Effect<ReadonlyMap<string, number>>
    readonly pendingCount: (sessionId: string) => Effect.Effect<number>
    readonly pendingForSession: (sessionId: string) => Effect.Effect<ReadonlyArray<Approval>>
    readonly listPending: Effect.Effect<ReadonlyArray<Approval>>
    readonly watchPending: Stream.Stream<ReadonlyArray<Approval>>
    readonly expireSession: (sessionId: string) => Effect.Effect<void>
  }
>()("humanity/ApprovalService") {
  static readonly layer = Layer.effect(
    ApprovalService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const events = yield* SessionEvents

      const waiters = new Map<string, Waiter>()
      const allowedInSession = new Map<string, Set<string>>()
      const allowsInSession = (sessionId: string, toolName: string) =>
        allowedInSession.get(sessionId)?.has(toolName) === true
      const allowInSession = (sessionId: string, toolName: string) => {
        const tools = allowedInSession.get(sessionId) ?? new Set<string>()
        tools.add(toolName)
        allowedInSession.set(sessionId, tools)
      }
      const forgetAllowed = (sessionId: string) =>
        Effect.sync(() => {
          allowedInSession.delete(sessionId)
        })
      const decisionLock = yield* Semaphore.make(1)
      const now = Effect.map(DateTime.now, DateTime.formatIso)

      const findChange = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: ChangeRow,
        execute: (id) => sql`SELECT * FROM proposed_changes WHERE id = ${id}`,
      })
      const summaries = SqlSchema.findAll({
        Request: Schema.String,
        Result: SummaryRow,
        execute: (
          sessionId,
        ) => sql`SELECT id,session_id,tool_use_id,tool_name,file_path,kind,status,comment,created_at,decided_at,
          counts_json,
          CASE WHEN counts_json IS NULL THEN hunks_json ELSE '[]' END AS hunks_json
          FROM proposed_changes WHERE session_id=${sessionId} AND status<>'pending' ORDER BY rowid`,
      })
      const pendingSession = (sessionId: string | undefined) =>
        sessionId === undefined ? sql`` : sql`AND session_id = ${sessionId}`
      const findPendingChanges = SqlSchema.findAll({
        Request: Schema.UndefinedOr(Schema.String),
        Result: ChangeRow,
        execute: (id) =>
          sql`SELECT * FROM proposed_changes WHERE status = 'pending' ${pendingSession(id)} ORDER BY rowid`,
      })
      const findPendingConfirmations = SqlSchema.findAll({
        Request: Schema.UndefinedOr(Schema.String),
        Result: ConfirmationRow,
        execute: (id) =>
          sql`SELECT * FROM confirmations WHERE status = 'pending' ${pendingSession(id)} ORDER BY rowid`,
      })
      const findConfirmation = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: ConfirmationRow,
        execute: (id) => sql`SELECT * FROM confirmations WHERE id = ${id}`,
      })
      const findConfirmations = SqlSchema.findAll({
        Request: Schema.String,
        Result: ConfirmationRow,
        execute: (sessionId) =>
          sql`SELECT * FROM confirmations WHERE session_id = ${sessionId} ORDER BY rowid`,
      })

      const getChange = (id: string) =>
        findChange(id).pipe(Effect.map(Option.map(toChange)), Effect.orDie)
      const getConfirmation = (id: string) =>
        findConfirmation(id).pipe(Effect.map(Option.map(toConfirmation)), Effect.orDie)

      const pendingChanged = yield* PubSub.sliding<void>(1)
      yield* Effect.addFinalizer(() => PubSub.shutdown(pendingChanged))

      const publish = (approval: Approval, tag: "ApprovalRequested" | "ApprovalResolved") =>
        events
          .publish(
            approval._tag === "change"
              ? approval.change.sessionId
              : approval.confirmation.sessionId,
            tag === "ApprovalResolved" && approval._tag === "change"
              ? { _tag: tag, approval: summaryOf(approval.change) }
              : { _tag: tag, approval },
          )
          .pipe(Effect.andThen(PubSub.publish(pendingChanged, undefined)), Effect.asVoid)

      const saveChangeOutcome = (change: ProposedChange) =>
        Effect.gen(function* () {
          const hunks = yield* Schema.encodeEffect(HunksJson)(change.hunks)
          yield* sql`
            UPDATE proposed_changes SET ${sql.update({
              hunks_json: hunks,
              status: change.status,
              comment: change.comment ?? null,
              decided_at: change.decidedAt ?? null,
            })}
            WHERE id = ${change.id}
          `
        }).pipe(Effect.orDie)

      const saveConfirmationOutcome = (confirmation: PendingConfirmation) =>
        sql`
          UPDATE confirmations SET ${sql.update({
            status: confirmation.status,
            comment: confirmation.comment ?? null,
            answers_json:
              confirmation.answers === undefined ? null : JSON.stringify(confirmation.answers),
            decided_at: confirmation.decidedAt ?? null,
          })}
          WHERE id = ${confirmation.id}
        `.pipe(Effect.asVoid, Effect.orDie)

      const expire = (id: string) =>
        Effect.gen(function* () {
          const waiter = waiters.get(id)
          waiters.delete(id)
          const decidedAt = yield* now
          const change = yield* getChange(id)
          if (Option.isSome(change) && change.value.status === "pending") {
            const expired: ProposedChange = { ...change.value, status: "expired", decidedAt }
            yield* saveChangeOutcome(expired)
            yield* publish({ _tag: "change", change: expired }, "ApprovalResolved")
          }
          const confirmation = yield* getConfirmation(id)
          if (Option.isSome(confirmation) && confirmation.value.status === "pending") {
            const expired: PendingConfirmation = {
              ...confirmation.value,
              status: "expired",
              decidedAt,
            }
            yield* saveConfirmationOutcome(expired)
            yield* publish({ _tag: "confirmation", confirmation: expired }, "ApprovalResolved")
          }
          if (waiter !== undefined) {
            yield* Deferred.succeed(waiter.deferred, {
              behavior: "deny",
              message: INTERRUPTED_MESSAGE,
            })
          }
        })

      const wait = (id: string, sessionId: string, register: Effect.Effect<void>) =>
        Effect.gen(function* () {
          const deferred = yield* Deferred.make<PermissionDecision>()
          waiters.set(id, { sessionId, deferred })
          yield* register
          return yield* Deferred.await(deferred)
        }).pipe(
          Effect.onInterrupt(() => decisionLock.withPermits(1)(expire(id))),
          Effect.ensuring(Effect.sync(() => waiters.delete(id))),
        )

      const requestChange = (change: ProposedChange) =>
        wait(
          change.id,
          change.sessionId,
          Effect.gen(function* () {
            const hunks = yield* Schema.encodeEffect(HunksJson)(change.hunks).pipe(Effect.orDie)
            yield* sql`
              INSERT INTO proposed_changes ${sql.insert({
                id: change.id,
                session_id: change.sessionId,
                tool_use_id: change.toolUseId,
                tool_name: change.toolName,
                file_path: change.filePath,
                kind: change.kind,
                original_content: change.originalContent,
                proposed_content: change.proposedContent,
                hunks_json: hunks,
                counts_json: JSON.stringify(countChanges(change.hunks)),
                status: change.status,
                created_at: change.createdAt,
                decided_at: null,
              })}
            `.pipe(Effect.orDie)
            yield* publish({ _tag: "change", change }, "ApprovalRequested")
          }),
        )

      const requestConfirmation = (confirmation: PendingConfirmation) =>
        wait(
          confirmation.id,
          confirmation.sessionId,
          Effect.gen(function* () {
            yield* sql`
              INSERT INTO confirmations ${sql.insert({
                id: confirmation.id,
                session_id: confirmation.sessionId,
                tool_use_id: confirmation.toolUseId,
                tool_name: confirmation.toolName,
                input_json: JSON.stringify(confirmation.input ?? null),
                secrets_json:
                  confirmation.secrets === undefined ? null : JSON.stringify(confirmation.secrets),
                status: confirmation.status,
                comment: null,
                created_at: confirmation.createdAt,
                decided_at: null,
              })}
            `.pipe(Effect.orDie)
            yield* publish({ _tag: "confirmation", confirmation }, "ApprovalRequested")
          }),
        )

      const pendingWaiter = (id: string, status: Option.Option<string>) =>
        Effect.gen(function* () {
          if (Option.isNone(status)) return yield* new ApprovalNotFound({ id })
          if (status.value !== "pending") {
            return yield* new ApprovalAlreadyDecided({ id, status: status.value })
          }
          const waiter = waiters.get(id)
          if (waiter === undefined) return yield* new ApprovalNotFound({ id })
          return waiter
        })

      // Once a decision holds the lock, finish both persistence and waking the caller.
      const decideChange = (changeId: string, options: DecisionOptions) =>
        decisionLock.withPermits(1)(
          Effect.gen(function* () {
            const stored = yield* getChange(changeId)
            const waiter = yield* pendingWaiter(
              changeId,
              Option.map(stored, (change) => change.status),
            )
            const change = Option.getOrThrow(stored)
            const allowed = options.decision === "allow"
            const comment = options.comment?.trim()

            if (allowed && options.allowForSession === true) {
              allowInSession(change.sessionId, change.toolName)
            }

            const resolved: ProposedChange = {
              ...change,
              hunks: change.hunks.map((hunk) => ({
                ...hunk,
                status: allowed ? ("approved" as const) : ("rejected" as const),
              })),
              status: allowed ? "applied" : "rejected",
              ...(!allowed && comment ? { comment } : {}),
              decidedAt: yield* now,
            }
            yield* saveChangeOutcome(resolved)
            waiters.delete(changeId)
            yield* publish({ _tag: "change", change: resolved }, "ApprovalResolved")
            yield* Deferred.succeed(
              waiter.deferred,
              allowed
                ? { behavior: "allow" }
                : { behavior: "deny", message: changeDeniedMessage(change.filePath, comment) },
            )
            return resolved
          }).pipe(Effect.uninterruptible),
        )

      const decideConfirmation = (confirmationId: string, options: ConfirmationOptions) =>
        decisionLock.withPermits(1)(
          Effect.gen(function* () {
            const stored = yield* getConfirmation(confirmationId)
            const waiter = yield* pendingWaiter(
              confirmationId,
              Option.map(stored, (confirmation) => confirmation.status),
            )
            const confirmation = Option.getOrThrow(stored)
            const comment = options.comment?.trim()
            const isQuestion = confirmation.toolName === QUESTION_TOOL
            const isPlan = confirmation.toolName === PLAN_TOOL
            const isSecret = confirmation.toolName === SETUP_ASKS.request_secret
            const allowed = options.decision === "allow"
            const answers = isQuestion && allowed ? options.answers : undefined

            if (
              allowed &&
              options.allowForSession === true &&
              !isQuestion &&
              !isPlan &&
              !isSecret
            ) {
              allowInSession(confirmation.sessionId, confirmation.toolName)
            }

            const resolved: PendingConfirmation = {
              ...confirmation,
              status: allowed ? "allowed" : "denied",
              ...(comment ? { comment } : {}),
              ...(answers === undefined ? {} : { answers }),
              decidedAt: yield* now,
            }
            yield* saveConfirmationOutcome(resolved)
            waiters.delete(confirmationId)
            yield* publish({ _tag: "confirmation", confirmation: resolved }, "ApprovalResolved")
            const added = isPlan
              ? { startIn: options.startIn, note: comment }
              : isSecret
                ? { secret: options.secret }
                : answers === undefined
                  ? undefined
                  : { answers }
            const decision: PermissionDecision = allowed
              ? {
                  behavior: "allow",
                  ...(added === undefined
                    ? {}
                    : { updatedInput: { ...asRecord(confirmation.input), ...added } }),
                }
              : {
                  behavior: "deny",
                  message: confirmationDeniedMessage(confirmation.toolName, comment),
                }
            yield* Deferred.succeed(waiter.deferred, decision)
            return resolved
          }).pipe(Effect.uninterruptible),
        )

      const listForSession = (sessionId: string) =>
        Effect.gen(function* () {
          const resolved = yield* summaries(sessionId)
          const changes = yield* findPendingChanges(sessionId)
          const confirmations = yield* findConfirmations(sessionId)
          return [
            ...resolved.map((row): TranscriptApproval => ({
              _tag: "change",
              change: {
                ...metadataOf(row),
                status: row.status,
                ...(row.counts_json ?? countChanges(row.hunks_json)),
              },
            })),
            ...changes.map((row): Approval => ({ _tag: "change", change: toChange(row) })),
            ...confirmations.map((row): Approval => ({
              _tag: "confirmation",
              confirmation: toConfirmation(row),
            })),
          ].sort(byCreation)
        }).pipe(sql.withTransaction, Effect.orDie)

      const pendingCount = (sessionId: string) =>
        Effect.sync(
          () => [...waiters.values()].filter((waiter) => waiter.sessionId === sessionId).length,
        )

      const pendingForSession = (sessionId?: string) =>
        Effect.gen(function* () {
          const changes = yield* findPendingChanges(sessionId).pipe(Effect.orDie)
          const confirmations = yield* findPendingConfirmations(sessionId).pipe(Effect.orDie)
          return [
            ...changes.map((row): Approval => ({ _tag: "change", change: toChange(row) })),
            ...confirmations.map((row): Approval => ({
              _tag: "confirmation",
              confirmation: toConfirmation(row),
            })),
          ]
            .filter((approval) => waiters.has(approvalId(approval)))
            .sort(byCreation)
        })

      const listPending = pendingForSession()
      const watchPending: Stream.Stream<ReadonlyArray<Approval>> = Stream.unwrap(
        Effect.gen(function* () {
          const changes = yield* PubSub.subscribe(pendingChanged)
          return Stream.concat(Stream.succeed(undefined), Stream.fromSubscription(changes)).pipe(
            Stream.mapEffect(() => listPending),
          )
        }),
      )

      const expireSession = (sessionId: string) =>
        decisionLock.withPermits(1)(
          Effect.forEach(
            [...waiters.entries()].filter(([, waiter]) => waiter.sessionId === sessionId),
            ([id]) => expire(id),
            { discard: true },
          ),
        )

      const restartedAt = yield* now
      yield* sql`UPDATE proposed_changes SET status = 'expired', decided_at = ${restartedAt} WHERE status = 'pending'`.pipe(
        Effect.orDie,
      )
      yield* sql`UPDATE confirmations SET status = 'expired', decided_at = ${restartedAt} WHERE status = 'pending'`.pipe(
        Effect.orDie,
      )

      return ApprovalService.of({
        requestChange,
        requestConfirmation,
        decideChange,
        decideConfirmation,
        allowsInSession,
        forgetAllowed,
        getChange: (id) =>
          Effect.flatMap(
            getChange(id),
            Option.match({
              onNone: () => Effect.fail(new ApprovalNotFound({ id })),
              onSome: Effect.succeed,
            }),
          ),
        listForSession,
        pendingCounts: Effect.sync(() => {
          const counts = new Map<string, number>()
          for (const { sessionId } of waiters.values())
            counts.set(sessionId, (counts.get(sessionId) ?? 0) + 1)
          return counts
        }),
        pendingCount,
        pendingForSession,
        listPending,
        watchPending,
        expireSession,
      })
    }),
  )
}
