import {
  type Capture,
  type CaptureDraft,
  CaptureFrame,
  CaptureRect,
  CaptureRole,
  CaptureUnavailable,
  effectiveSettingsOf,
  FlowOutcome,
  type FlowResult,
  type FlowResultDraft,
  maskUrl,
  type Session,
  SessionId,
  type SessionNotFound,
  type VisualEvidence,
  type VisualFlow,
  VisualStep,
} from "@humanity/contracts"
import { Context, DateTime, Effect, FileSystem, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import { checkRevision } from "../checks/revision.ts"
import { isInsideDir } from "../paths.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { GitService } from "./GitService.ts"
import { ProjectService } from "./ProjectService.ts"
import { SessionService } from "./SessionService.ts"

const now = Effect.map(DateTime.now, DateTime.formatIso)

export const MAX_THREAD_CAPTURES = 200
const MAX_CAPTURE_BYTES = 15 * 1024 * 1024

const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** What the bytes are, whatever the file is called. */
export const pictureType = (bytes: Buffer): string | undefined =>
  bytes.subarray(0, 8).equals(PNG)
    ? "image/png"
    : bytes[0] === 0xff && bytes[1] === 0xd8
      ? "image/jpeg"
      : bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP"
        ? "image/webp"
        : undefined

const CaptureRow = Schema.Struct({
  id: Schema.String,
  session_id: SessionId,
  pair_id: Schema.String,
  role: CaptureRole,
  label: Schema.String,
  frame_json: Schema.fromJsonString(CaptureFrame),
  manual: Schema.Number,
  masks_json: Schema.fromJsonString(Schema.Array(CaptureRect)),
  console_errors: Schema.Number,
  network_errors: Schema.Number,
  media_type: Schema.String,
  created_at: Schema.String,
})

const toCapture = (row: typeof CaptureRow.Type): Capture => ({
  id: row.id,
  sessionId: row.session_id,
  pairId: row.pair_id,
  role: row.role,
  label: row.label,
  frame: row.frame_json,
  manual: row.manual === 1,
  masks: row.masks_json,
  consoleErrors: row.console_errors,
  networkErrors: row.network_errors,
  createdAt: row.created_at,
})

const FlowRow = Schema.Struct({
  id: Schema.String,
  session_id: SessionId,
  name: Schema.String,
  steps_json: Schema.fromJsonString(Schema.Array(VisualStep)),
  updated_at: Schema.String,
})

const toFlow = (row: typeof FlowRow.Type): VisualFlow => ({
  id: row.id,
  sessionId: row.session_id,
  name: row.name,
  steps: row.steps_json,
  updatedAt: row.updated_at,
})

const ResultRow = Schema.Struct({
  id: Schema.String,
  flow_id: Schema.String,
  flow_name: Schema.String,
  viewport: Schema.String,
  outcome: FlowOutcome,
  step: Schema.NullOr(Schema.Number),
  detail: Schema.String,
  capture_id: Schema.NullOr(Schema.String),
  console_errors: Schema.Number,
  network_errors: Schema.Number,
  fingerprint: Schema.NullOr(Schema.String),
  created_at: Schema.String,
})

const refuse = (reason: string) => new CaptureUnavailable({ reason })

type Failure = SessionNotFound | CaptureUnavailable

export class CaptureService extends Context.Service<
  CaptureService,
  {
    readonly evidence: (sessionId: string) => Effect.Effect<VisualEvidence, SessionNotFound>
    readonly captures: (sessionId: string) => Effect.Effect<ReadonlyArray<Capture>>
    readonly add: (sessionId: string, draft: CaptureDraft) => Effect.Effect<Capture, Failure>
    readonly image: (sessionId: string, captureId: string) => Effect.Effect<string, Failure>
    readonly setMasks: (
      sessionId: string,
      pairId: string,
      masks: ReadonlyArray<CaptureRect>,
    ) => Effect.Effect<void, SessionNotFound>
    readonly remove: (sessionId: string, captureId: string) => Effect.Effect<void, SessionNotFound>
    readonly saveFlow: (
      sessionId: string,
      flow: {
        readonly id?: string | undefined
        readonly name: string
        readonly steps: ReadonlyArray<VisualStep>
      },
    ) => Effect.Effect<VisualFlow, Failure>
    readonly removeFlow: (sessionId: string, flowId: string) => Effect.Effect<void, SessionNotFound>
    readonly recordResult: (
      sessionId: string,
      result: FlowResultDraft,
    ) => Effect.Effect<FlowResult, Failure>
  }
>()("humanity/CaptureService") {
  static readonly layer = Layer.effect(
    CaptureService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const sessions = yield* SessionService
      const projects = yield* ProjectService
      const git = yield* GitService
      const fs = yield* FileSystem.FileSystem
      const config = yield* ServerConfig

      const findCaptures = SqlSchema.findAll({
        Request: Schema.String,
        Result: CaptureRow,
        execute: (sessionId) =>
          sql`SELECT * FROM captures WHERE session_id = ${sessionId} ORDER BY rowid`,
      })
      const findFlows = SqlSchema.findAll({
        Request: Schema.String,
        Result: FlowRow,
        execute: (sessionId) =>
          sql`SELECT * FROM visual_flows WHERE session_id = ${sessionId} ORDER BY rowid`,
      })
      const findResults = SqlSchema.findAll({
        Request: Schema.String,
        Result: ResultRow,
        execute: (sessionId) => sql`
          SELECT r.*, f.name AS flow_name FROM visual_flow_results r
          JOIN visual_flows f ON f.id = r.flow_id
          WHERE r.session_id = ${sessionId} ORDER BY r.rowid DESC LIMIT 100
        `,
      })

      const captures = (sessionId: string) =>
        findCaptures(sessionId).pipe(
          Effect.map((rows) => rows.map(toCapture)),
          Effect.orDie,
        )

      const fileOf = (sessionId: string, captureId: string, mediaType: string) => {
        const path = join(
          config.capturesDir,
          sessionId,
          `${captureId}.${EXTENSIONS[mediaType] ?? "png"}`,
        )
        return isInsideDir(config.capturesDir, path) ? path : undefined
      }

      const revisionOf = (session: Session) =>
        Effect.gen(function* () {
          const project = yield* projects.get(session.projectId)
          const patterns = effectiveSettingsOf(project).sensitivePaths
          return (yield* checkRevision(git, session.worktreePath, patterns))?.fingerprint ?? null
        }).pipe(Effect.orElseSucceed(() => null))

      const freshness = (then: string | null, current: string | null): FlowResult["freshness"] =>
        then === null || current === null ? "unknown" : then === current ? "current" : "outdated"

      const toResult = (row: typeof ResultRow.Type, current: string | null): FlowResult => ({
        id: row.id,
        flowId: row.flow_id,
        flowName: row.flow_name,
        viewport: row.viewport,
        outcome: row.outcome,
        step: row.step,
        detail: row.detail,
        captureId: row.capture_id,
        consoleErrors: row.console_errors,
        networkErrors: row.network_errors,
        freshness: freshness(row.fingerprint, current),
        createdAt: row.created_at,
      })

      const evidence = Effect.fn("CaptureService.evidence")(function* (sessionId: string) {
        const session = yield* sessions.get(sessionId)
        const results = yield* findResults(sessionId).pipe(Effect.orDie)
        const current = results.length === 0 ? null : yield* revisionOf(session)
        return {
          captures: yield* captures(sessionId),
          flows: (yield* findFlows(sessionId).pipe(Effect.orDie)).map(toFlow),
          results: results.map((row) => toResult(row, current)),
        }
      })

      const deleteFile = (sessionId: string, row: typeof CaptureRow.Type) => {
        const path = fileOf(sessionId, row.id, row.media_type)
        return path === undefined
          ? Effect.void
          : fs.remove(path, { force: true }).pipe(Effect.ignore)
      }

      const add = Effect.fn("CaptureService.add")(function* (
        sessionId: string,
        draft: CaptureDraft,
      ) {
        yield* sessions.get(sessionId)
        const bytes = Buffer.from(draft.image.data, "base64")
        const mediaType = pictureType(bytes)
        if (mediaType === undefined) return yield* refuse("Add a PNG, JPEG or WebP picture.")
        if (bytes.length > MAX_CAPTURE_BYTES) {
          return yield* refuse("The picture is too large: 15 MB is the most.")
        }
        const known = yield* findCaptures(sessionId).pipe(Effect.orDie)
        if (known.length >= MAX_THREAD_CAPTURES) {
          return yield* refuse(
            `A thread keeps ${MAX_THREAD_CAPTURES} captures. Delete some of them first.`,
          )
        }
        const id = randomUUID()
        const path = fileOf(sessionId, id, mediaType)
        if (path === undefined) return yield* refuse("The picture could not be saved.")
        yield* fs.makeDirectory(join(config.capturesDir, sessionId), { recursive: true }).pipe(
          Effect.andThen(fs.writeFile(path, bytes)),
          Effect.mapError((error) => refuse(`The picture could not be saved: ${error.message}`)),
        )
        const capture: Capture = {
          id,
          sessionId: SessionId.make(sessionId),
          pairId: draft.pairId,
          role: draft.role,
          label: draft.label,
          frame: { ...draft.frame, url: maskUrl(draft.frame.url) },
          manual: draft.manual,
          masks: known.find((row) => row.pair_id === draft.pairId)?.masks_json ?? [],
          consoleErrors: draft.consoleErrors,
          networkErrors: draft.networkErrors,
          createdAt: yield* now,
        }
        yield* sql`INSERT INTO captures ${sql.insert({
          id,
          session_id: sessionId,
          pair_id: capture.pairId,
          role: capture.role,
          label: capture.label,
          frame_json: JSON.stringify(capture.frame),
          manual: capture.manual ? 1 : 0,
          masks_json: JSON.stringify(capture.masks),
          console_errors: capture.consoleErrors,
          network_errors: capture.networkErrors,
          media_type: mediaType,
          created_at: capture.createdAt,
        })}`.pipe(Effect.orDie)
        // One pair has one before and one after: a new one takes the place of the old one.
        if (draft.role === "step") return capture
        for (const row of known) {
          if (row.pair_id !== draft.pairId || row.role !== draft.role) continue
          yield* sql`DELETE FROM captures WHERE id = ${row.id}`.pipe(Effect.orDie)
          yield* deleteFile(sessionId, row)
        }
        return capture
      })

      const image = Effect.fn("CaptureService.image")(function* (
        sessionId: string,
        captureId: string,
      ) {
        yield* sessions.get(sessionId)
        const row = (yield* findCaptures(sessionId).pipe(Effect.orDie)).find(
          (each) => each.id === captureId,
        )
        const path = row === undefined ? undefined : fileOf(sessionId, row.id, row.media_type)
        if (path === undefined) return yield* refuse("This capture was deleted.")
        const bytes = yield* fs
          .readFile(path)
          .pipe(Effect.mapError(() => refuse("The file of this capture is gone.")))
        return Buffer.from(bytes).toString("base64")
      })

      const setMasks = Effect.fn("CaptureService.setMasks")(function* (
        sessionId: string,
        pairId: string,
        masks: ReadonlyArray<CaptureRect>,
      ) {
        yield* sessions.get(sessionId)
        yield* sql`
          UPDATE captures SET masks_json = ${JSON.stringify(masks)}
          WHERE session_id = ${sessionId} AND pair_id = ${pairId}
        `.pipe(Effect.orDie)
      })

      const remove = Effect.fn("CaptureService.remove")(function* (
        sessionId: string,
        captureId: string,
      ) {
        yield* sessions.get(sessionId)
        const row = (yield* findCaptures(sessionId).pipe(Effect.orDie)).find(
          (each) => each.id === captureId,
        )
        if (row === undefined) return
        yield* sql`DELETE FROM captures WHERE id = ${captureId}`.pipe(Effect.orDie)
        yield* deleteFile(sessionId, row)
      })

      const saveFlow = Effect.fn("CaptureService.saveFlow")(function* (
        sessionId: string,
        flow: {
          readonly id?: string | undefined
          readonly name: string
          readonly steps: ReadonlyArray<VisualStep>
        },
      ) {
        yield* sessions.get(sessionId)
        if (flow.steps.length === 0) return yield* refuse("Record at least one step.")
        const saved: VisualFlow = {
          id: flow.id ?? randomUUID(),
          sessionId: SessionId.make(sessionId),
          name: flow.name,
          steps: flow.steps,
          updatedAt: yield* now,
        }
        const steps = JSON.stringify(saved.steps)
        if (flow.id === undefined) {
          yield* sql`INSERT INTO visual_flows ${sql.insert({
            id: saved.id,
            session_id: sessionId,
            name: saved.name,
            steps_json: steps,
            updated_at: saved.updatedAt,
          })}`.pipe(Effect.orDie)
          return saved
        }
        const known = (yield* findFlows(sessionId).pipe(Effect.orDie)).find(
          (each) => each.id === flow.id,
        )
        if (known === undefined) return yield* refuse("This flow was deleted.")
        yield* sql`
          UPDATE visual_flows SET name = ${saved.name}, steps_json = ${steps},
            updated_at = ${saved.updatedAt}
          WHERE id = ${saved.id}
        `.pipe(Effect.orDie)
        // The old results are of other steps.
        if (JSON.stringify(known.steps_json) !== steps) {
          yield* sql`DELETE FROM visual_flow_results WHERE flow_id = ${saved.id}`.pipe(Effect.orDie)
        }
        return saved
      })

      const removeFlow = Effect.fn("CaptureService.removeFlow")(function* (
        sessionId: string,
        flowId: string,
      ) {
        yield* sessions.get(sessionId)
        yield* sql`DELETE FROM visual_flows WHERE id = ${flowId} AND session_id = ${sessionId}`.pipe(
          Effect.orDie,
        )
      })

      const recordResult = Effect.fn("CaptureService.recordResult")(function* (
        sessionId: string,
        result: FlowResultDraft,
      ) {
        const session = yield* sessions.get(sessionId)
        const flow = (yield* findFlows(sessionId).pipe(Effect.orDie)).find(
          (each) => each.id === result.flowId,
        )
        if (flow === undefined) return yield* refuse("This flow was deleted.")
        const known = yield* captures(sessionId)
        const captureId = known.some((each) => each.id === result.captureId)
          ? result.captureId
          : null
        const fingerprint = yield* revisionOf(session)
        const row = {
          id: randomUUID(),
          session_id: sessionId,
          flow_id: result.flowId,
          viewport: result.viewport,
          outcome: result.outcome,
          step: result.step,
          detail: result.detail,
          capture_id: captureId,
          console_errors: result.consoleErrors,
          network_errors: result.networkErrors,
          fingerprint,
          created_at: yield* now,
        }
        yield* sql`INSERT INTO visual_flow_results ${sql.insert(row)}`.pipe(Effect.orDie)
        return toResult({ ...row, flow_name: flow.name }, fingerprint)
      })

      return CaptureService.of({
        evidence,
        captures,
        add,
        image,
        setMasks,
        remove,
        saveFlow,
        removeFlow,
        recordResult,
      })
    }),
  )
}
