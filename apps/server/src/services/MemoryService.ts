import {
  AgentProvider,
  type ArchitectureDecision,
  type ArchitectureDecisionDraft,
  correctionIn,
  estimatedTokens,
  isNoProject,
  isProtectedPath,
  type KeepSuggestion,
  MAX_MEMORY_IMPORT,
  memoriesFromMarkdown,
  memoriesToMarkdown,
  type Memory,
  memoryBlock,
  MEMORY_NONE_LEFT,
  MemoryCategory,
  type MemoryChange,
  memoryConflicts,
  type MemoryDelivery,
  type MemoryDraft,
  type MemoryExportPreview,
  type MemoryList,
  type MemorySelection,
  MemorySource,
  MemoryState,
  MemoryUnavailable,
  ProjectId,
  type ProjectNotFound,
  relateStatements,
  secretInMemory,
  selectMemories,
  sensitiveMatcher,
  effectiveSettingsOf,
  type Session,
} from "@humanity/contracts"
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { randomUUID } from "node:crypto"
import { readWorkspaceFile, resolveNew, writeWorkspaceFile } from "../files/workspaceFiles.ts"
import { PreferencesService } from "./PreferencesService.ts"
import { ProjectService } from "./ProjectService.ts"

const now = Effect.map(DateTime.now, DateTime.formatIso)

const MemoryRow = Schema.Struct({
  id: Schema.String,
  project_id: Schema.NullOr(ProjectId),
  category: MemoryCategory,
  statement: Schema.String,
  rationale: Schema.String,
  state: MemoryState,
  pinned: Schema.Number,
  superseded_by: Schema.NullOr(Schema.String),
  providers_json: Schema.NullOr(Schema.fromJsonString(Schema.Array(AgentProvider))),
  source_json: Schema.fromJsonString(MemorySource),
  created_at: Schema.String,
  updated_at: Schema.String,
})

const toMemory = (row: typeof MemoryRow.Type): Memory => ({
  id: row.id,
  projectId: row.project_id,
  category: row.category,
  statement: row.statement,
  rationale: row.rationale,
  state: row.state,
  pinned: row.pinned === 1,
  supersededBy: row.superseded_by,
  providers: row.providers_json,
  source: row.source_json,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const DecisionRow = Schema.Struct({
  id: Schema.String,
  project_id: ProjectId,
  title: Schema.String,
  rationale: Schema.String,
  decided_at: Schema.String,
  superseded_by: Schema.NullOr(Schema.String),
  memory_id: Schema.NullOr(Schema.String),
  source_json: Schema.fromJsonString(MemorySource),
  updated_at: Schema.String,
})

const toDecision = (row: typeof DecisionRow.Type): ArchitectureDecision => ({
  id: row.id,
  projectId: row.project_id,
  title: row.title,
  rationale: row.rationale,
  decidedAt: row.decided_at,
  supersededBy: row.superseded_by,
  memoryId: row.memory_id,
  source: row.source_json,
  updatedAt: row.updated_at,
})

/** How many times one thread may suggest something to keep. */
const MAX_SUGGESTIONS = 8

type Failure = MemoryUnavailable | ProjectNotFound

const refuse = (reason: string) => new MemoryUnavailable({ reason })

export interface PreparedMemory {
  readonly text: string
  readonly sent: (messageId: string) => Effect.Effect<void>
}

export class MemoryService extends Context.Service<
  MemoryService,
  {
    readonly list: (projectId: string | null) => Effect.Effect<MemoryList>
    readonly save: (draft: MemoryDraft, supersedes?: string) => Effect.Effect<Memory, Failure>
    readonly change: (id: string, change: MemoryChange) => Effect.Effect<Memory, MemoryUnavailable>
    readonly remove: (id: string) => Effect.Effect<void>
    readonly selection: (options: {
      readonly projectId: string
      readonly provider: AgentProvider
      readonly sessionId?: string | undefined
      readonly excluded?: ReadonlyArray<string> | undefined
    }) => Effect.Effect<MemorySelection>
    readonly exclude: (
      sessionId: string,
      memoryId: string,
      excluded: boolean,
    ) => Effect.Effect<void>
    readonly deliveries: (sessionId: string) => Effect.Effect<ReadonlyArray<MemoryDelivery>>
    /** What to put before the next message, if the agent does not have it already. */
    readonly prepare: (
      session: Session,
      fresh: boolean,
    ) => Effect.Effect<PreparedMemory | undefined>
    readonly noticeCorrection: (
      session: Session,
      text: string,
      messageId: string,
    ) => Effect.Effect<void>
    /** Keeps what an agent found worth remembering as a suggestion, for the human to decide. */
    readonly suggest: (
      session: Pick<Session, "id" | "projectId" | "title">,
      suggestion: KeepSuggestion,
    ) => Effect.Effect<Memory, Failure>
    readonly exportPreview: (
      projectId: string,
      path: string,
    ) => Effect.Effect<MemoryExportPreview, Failure>
    readonly exportTo: (options: {
      readonly projectId: string
      readonly path: string
      readonly before: string
      readonly after: string
    }) => Effect.Effect<void, Failure>
    readonly importFrom: (
      projectId: string,
      path: string,
    ) => Effect.Effect<{ readonly added: number; readonly skipped: number }, Failure>
    readonly decisions: (
      projectId: string | null,
    ) => Effect.Effect<ReadonlyArray<ArchitectureDecision>>
    readonly saveDecision: (
      draft: ArchitectureDecisionDraft,
    ) => Effect.Effect<ArchitectureDecision, Failure>
    readonly removeDecision: (id: string) => Effect.Effect<void>
  }
>()("humanity/MemoryService") {
  static readonly layer = Layer.effect(
    MemoryService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const projects = yield* ProjectService
      const preferences = yield* PreferencesService
      /** What each thread suggested since the app started, so nothing turned down comes back. */
      const suggestedIn = new Map<string, ReadonlyArray<string>>()

      const selectAll = SqlSchema.findAll({
        Request: Schema.NullOr(Schema.String),
        Result: MemoryRow,
        execute: (projectId) =>
          projectId === null
            ? sql`SELECT * FROM memories ORDER BY pinned DESC, updated_at DESC, rowid DESC`
            : sql`
                SELECT * FROM memories WHERE project_id IS NULL OR project_id = ${projectId}
                ORDER BY pinned DESC, updated_at DESC, rowid DESC
              `,
      })
      const all = (projectId: string | null) =>
        selectAll(projectId).pipe(
          Effect.map((rows) => rows.map(toMemory)),
          Effect.orDie,
        )

      const selectOne = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: MemoryRow,
        execute: (id) => sql`SELECT * FROM memories WHERE id = ${id}`,
      })
      const find = (id: string) =>
        selectOne(id).pipe(
          Effect.orDie,
          Effect.flatMap(
            Option.match({
              onNone: () => Effect.fail(refuse("That memory was deleted.")),
              onSome: (row) => Effect.succeed(toMemory(row)),
            }),
          ),
        )

      const checkText = (draft: Pick<MemoryDraft, "statement" | "rationale">) => {
        const secret = secretInMemory(draft)
        return secret === undefined
          ? Effect.void
          : Effect.fail(
              refuse(
                `This has something that looks like a secret (${secret}). Memories reach every agent, so it was not saved.`,
              ),
            )
      }

      const checkProject = (projectId: string | null) =>
        projectId === null
          ? Effect.void
          : isNoProject(projectId)
            ? Effect.fail(refuse("This thread has no project. Save it for every project instead."))
            : Effect.asVoid(projects.get(projectId))

      const insert = (draft: MemoryDraft, state: MemoryState) =>
        Effect.gen(function* () {
          const at = yield* now
          const id = randomUUID()
          yield* sql`INSERT INTO memories ${sql.insert({
            id,
            project_id: draft.projectId,
            category: draft.category,
            statement: draft.statement,
            rationale: draft.rationale,
            state,
            pinned: draft.pinned ? 1 : 0,
            providers_json: draft.providers === null ? null : JSON.stringify(draft.providers),
            source_json: JSON.stringify(draft.source),
            created_at: at,
            updated_at: at,
          })}`.pipe(Effect.orDie)
          return id
        })

      const supersede = (id: string, by: string) =>
        Effect.gen(function* () {
          const old = yield* find(id)
          const next = yield* find(by)
          if (old.id === next.id) return yield* refuse("A memory cannot replace itself.")
          if (next.projectId !== null && next.projectId !== old.projectId) {
            return yield* refuse(
              "Only a memory of the same project, or of every project, can replace it.",
            )
          }
          if (next.state === "superseded") {
            return yield* refuse("That memory was itself replaced by another one.")
          }
          yield* sql`
            UPDATE memories SET state = 'superseded', superseded_by = ${by}, updated_at = ${yield* now}
            WHERE id = ${id}
          `.pipe(Effect.orDie)
        })

      const save = Effect.fn("MemoryService.save")(function* (
        draft: MemoryDraft,
        supersedes?: string,
      ) {
        yield* checkProject(draft.projectId)
        yield* checkText(draft)
        if (supersedes !== undefined) yield* find(supersedes)
        const id = yield* insert(draft, "approved")
        if (supersedes !== undefined) {
          yield* supersede(supersedes, id).pipe(
            Effect.tapError(() => sql`DELETE FROM memories WHERE id = ${id}`.pipe(Effect.ignore)),
          )
        }
        return yield* find(id)
      })

      const change = Effect.fn("MemoryService.change")(function* (id: string, to: MemoryChange) {
        yield* find(id)
        const at = yield* now
        switch (to._tag) {
          case "Edit":
            yield* checkText(to)
            yield* sql`
              UPDATE memories SET category = ${to.category}, statement = ${to.statement},
                rationale = ${to.rationale},
                providers_json = ${to.providers === null ? null : JSON.stringify(to.providers)},
                updated_at = ${at}
              WHERE id = ${id}
            `.pipe(Effect.orDie)
            break
          case "Pin":
            yield* sql`UPDATE memories SET pinned = ${to.pinned ? 1 : 0} WHERE id = ${id}`.pipe(
              Effect.orDie,
            )
            break
          case "Approve":
            yield* sql`
              UPDATE memories SET state = 'approved', superseded_by = NULL, updated_at = ${at}
              WHERE id = ${id}
            `.pipe(Effect.orDie)
            break
          case "Disable":
            yield* sql`
              UPDATE memories SET state = 'disabled', superseded_by = NULL, updated_at = ${at}
              WHERE id = ${id}
            `.pipe(Effect.orDie)
            break
          case "Supersede":
            yield* supersede(id, to.by)
        }
        return yield* find(id)
      })

      const excludedIn = (sessionId: string) =>
        sql<{ readonly memory_id: string }>`
          SELECT memory_id FROM memory_exclusions WHERE session_id = ${sessionId}
        `.pipe(
          Effect.map((rows) => rows.map((row) => row.memory_id)),
          Effect.orDie,
        )

      const selection = Effect.fn("MemoryService.selection")(function* (options: {
        readonly projectId: string
        readonly provider: AgentProvider
        readonly sessionId?: string | undefined
        readonly excluded?: ReadonlyArray<string> | undefined
      }) {
        const stored = options.sessionId === undefined ? [] : yield* excludedIn(options.sessionId)
        return selectMemories(yield* all(options.projectId), {
          projectId: options.projectId,
          provider: options.provider,
          excluded: new Set([...stored, ...(options.excluded ?? [])]),
        })
      })

      const findDeliveries = SqlSchema.findAll({
        Request: Schema.String,
        Result: Schema.Struct({
          message_id: Schema.NullOr(Schema.String),
          provider: AgentProvider,
          text: Schema.String,
          created_at: Schema.String,
        }),
        execute: (sessionId) => sql`
          SELECT message_id, provider, text, created_at FROM memory_deliveries
          WHERE session_id = ${sessionId} ORDER BY rowid DESC LIMIT 50
        `,
      })
      const deliveries = (sessionId: string) =>
        findDeliveries(sessionId).pipe(
          Effect.map((rows) =>
            rows.map((row): MemoryDelivery => ({
              messageId: row.message_id,
              provider: row.provider,
              text: row.text,
              tokens: estimatedTokens(row.text),
              createdAt: row.created_at,
            })),
          ),
          Effect.orDie,
        )

      const prepare = Effect.fn("MemoryService.prepare")(function* (
        session: Session,
        fresh: boolean,
      ) {
        const on = (yield* preferences.workflow).memory
        const { entries, text } = on
          ? yield* selection({
              projectId: session.projectId,
              provider: session.provider,
              sessionId: session.id,
            })
          : { entries: [], text: "" }
        const last = (yield* deliveries(session.id))[0]?.text
        const included = entries
          .filter((entry) => entry.state === "included")
          .map((entry) => entry.memory)
        const replacement = memoryBlock(included, { replaces: true })
        if (fresh || last === undefined) {
          if (text === "") return undefined
        } else if (last === text || last === replacement) return undefined
        else if (text === "" && last === MEMORY_NONE_LEFT) return undefined
        const block =
          fresh || last === undefined ? text : text === "" ? MEMORY_NONE_LEFT : replacement
        return {
          text: block,
          sent: (messageId: string) =>
            Effect.gen(function* () {
              yield* sql`INSERT INTO memory_deliveries ${sql.insert({
                session_id: session.id,
                message_id: messageId,
                provider: session.provider,
                text: block,
                created_at: yield* now,
              })}`
            }).pipe(Effect.orDie),
        } satisfies PreparedMemory
      })

      const noticeCorrection = Effect.fn("MemoryService.noticeCorrection")(function* (
        session: Session,
        text: string,
        messageId: string,
      ) {
        if (isNoProject(session.projectId) || !(yield* preferences.workflow).memory) return
        const found = correctionIn(text)
        if (found === undefined) return
        const known = yield* all(session.projectId)
        if (
          known.some((each) => relateStatements(each.statement, found.statement) === "duplicate")
        ) {
          return
        }
        yield* insert(
          {
            projectId: session.projectId,
            category: found.category,
            statement: found.statement,
            rationale: "",
            pinned: false,
            providers: null,
            source: {
              kind: "correction",
              sessionId: session.id,
              messageId,
              label: session.title.slice(0, 300),
            },
          },
          "suggested",
        )
      })

      const suggest = Effect.fn("MemoryService.suggest")(function* (
        session: Pick<Session, "id" | "projectId" | "title">,
        { kind, statement, why }: KeepSuggestion,
      ) {
        if (!(yield* preferences.workflow).memory) {
          return yield* refuse("The human turned project memory off. Don't suggest anything more.")
        }
        if (isNoProject(session.projectId)) {
          return yield* refuse("This thread has no project to keep it for.")
        }
        yield* checkProject(session.projectId)
        const rationale = why ?? ""
        yield* checkText({ statement, rationale })
        const same = (other: string) => relateStatements(other, statement) === "duplicate"
        const known = (yield* all(session.projectId)).find((each) => same(each.statement))
        if (known !== undefined) {
          return yield* refuse(
            known.state === "approved"
              ? `The human kept this already: "${known.statement}". Follow it.`
              : "The human has this one already, as a suggestion or turned off. Leave it to them.",
          )
        }
        const before = suggestedIn.get(session.id) ?? []
        if (before.some(same)) {
          return yield* refuse("The human did not want to keep this. Don't suggest it again.")
        }
        if (before.length >= MAX_SUGGESTIONS) {
          return yield* refuse("That is enough suggestions for one thread.")
        }
        suggestedIn.set(session.id, [...before, statement])
        const id = yield* insert(
          {
            projectId: session.projectId,
            category: kind === "decision" ? "decision" : "convention",
            statement,
            rationale,
            pinned: false,
            providers: null,
            source: {
              kind: "agent",
              sessionId: session.id,
              messageId: null,
              label: session.title.slice(0, 300),
            },
          },
          "suggested",
        )
        return yield* find(id)
      })

      const folderFor = (projectId: string, path: string) =>
        Effect.gen(function* () {
          if (isNoProject(projectId)) return yield* refuse("There is no repository to write to.")
          const project = yield* projects.get(projectId)
          if (!/\.(?:md|markdown)$/i.test(path)) {
            return yield* refuse("Pick a Markdown file, with a name that ends in .md.")
          }
          if (
            isProtectedPath(path) ||
            sensitiveMatcher(effectiveSettingsOf(project).sensitivePaths)(path)
          ) {
            return yield* refuse(`${path} is a protected file. Pick another one.`)
          }
          return project.localPath
        })

      const readMarkdown = (folder: string, path: string) =>
        readWorkspaceFile(folder, path).pipe(
          Effect.mapError((error) =>
            error._tag === "FileNotFound" ? error : refuse(error.message),
          ),
          Effect.flatMap((file) =>
            file._tag === "Text"
              ? Effect.succeed(file)
              : Effect.fail(refuse(`${path} is not a text file.`)),
          ),
        )

      const exportPreview = Effect.fn("MemoryService.exportPreview")(function* (
        projectId: string,
        path: string,
      ) {
        const folder = yield* folderFor(projectId, path)
        const before = yield* readMarkdown(folder, path).pipe(
          Effect.map((file) => file.content),
          Effect.catchTag("FileNotFound", () =>
            resolveNew(folder, path).pipe(
              Effect.as(null),
              Effect.mapError((error) =>
                refuse(
                  error._tag === "FileNotFound"
                    ? `The folder of ${path} does not exist. Pick one that does.`
                    : error.message,
                ),
              ),
            ),
          ),
        )
        const own = (yield* all(projectId)).filter(
          (memory) => memory.projectId === projectId && memory.state === "approved",
        )
        if (own.length === 0) {
          return yield* refuse("This project has no approved memory to export yet.")
        }
        return {
          path,
          exists: before !== null,
          before: before ?? "",
          after: memoriesToMarkdown(own),
        }
      })

      const exportTo = Effect.fn("MemoryService.exportTo")(function* (options: {
        readonly projectId: string
        readonly path: string
        readonly before: string
        readonly after: string
      }) {
        const folder = yield* folderFor(options.projectId, options.path)
        const file = yield* readMarkdown(folder, options.path).pipe(
          Effect.catchTag("FileNotFound", () => Effect.succeed(null)),
        )
        if ((file?.content ?? "") !== options.before) {
          return yield* refuse(`${options.path} changed since the preview. Look at it again.`)
        }
        yield* writeWorkspaceFile(folder, {
          path: options.path,
          content: options.after,
          bom: file?.bom ?? false,
          baseVersion: file?.version ?? null,
          overwrite: false,
        }).pipe(Effect.mapError((error) => refuse(error.message)))
      })

      const importFrom = Effect.fn("MemoryService.importFrom")(function* (
        projectId: string,
        path: string,
      ) {
        const folder = yield* folderFor(projectId, path)
        const file = yield* readMarkdown(folder, path).pipe(
          Effect.mapError((error) =>
            error._tag === "FileNotFound" ? refuse(`${path} does not exist.`) : error,
          ),
        )
        const parsed = memoriesFromMarkdown(file.content)
        const known = (yield* all(projectId)).map((each) => each.statement)
        let added = 0
        for (const entry of parsed) {
          if (added >= MAX_MEMORY_IMPORT) break
          if (secretInMemory(entry) !== undefined) continue
          if (known.some((each) => relateStatements(each, entry.statement) === "duplicate"))
            continue
          known.push(entry.statement)
          yield* insert(
            {
              ...entry,
              projectId: ProjectId.make(projectId),
              pinned: false,
              providers: null,
              source: {
                kind: "import",
                sessionId: null,
                messageId: null,
                label: path.slice(0, 300),
              },
            },
            "suggested",
          )
          added += 1
        }
        return { added, skipped: parsed.length - added }
      })

      const selectDecisions = SqlSchema.findAll({
        Request: Schema.NullOr(Schema.String),
        Result: DecisionRow,
        execute: (projectId) =>
          projectId === null
            ? sql`SELECT * FROM architecture_decisions ORDER BY decided_at DESC, rowid DESC`
            : sql`
                SELECT * FROM architecture_decisions WHERE project_id = ${projectId}
                ORDER BY decided_at DESC, rowid DESC
              `,
      })
      const decisions = (projectId: string | null) =>
        selectDecisions(projectId).pipe(
          Effect.map((rows) => rows.map(toDecision)),
          Effect.orDie,
        )

      const saveDecision = Effect.fn("MemoryService.saveDecision")(function* (
        draft: ArchitectureDecisionDraft,
      ) {
        yield* checkProject(draft.projectId)
        yield* checkText({ statement: draft.title, rationale: draft.rationale })
        const known = yield* decisions(draft.projectId)
        const id = draft.id ?? randomUUID()
        if (draft.id !== undefined && !known.some((each) => each.id === id)) {
          return yield* refuse("That decision was deleted.")
        }
        if (draft.supersedes !== undefined) {
          const old = known.find((each) => each.id === draft.supersedes)
          if (old === undefined || old.id === id) {
            return yield* refuse("The decision it replaces is not in this project.")
          }
          // Following the replacements from the new one must never lead back to it.
          const next = new Map(known.map((each) => [each.id, each.supersededBy]))
          for (let at = next.get(id) ?? null; at !== null; at = next.get(at) ?? null) {
            if (at === old.id) return yield* refuse("That decision already replaces this one.")
          }
        }
        if (draft.memoryId != null) yield* find(draft.memoryId)
        const at = yield* now
        yield* Effect.gen(function* () {
          yield* sql`
            INSERT INTO architecture_decisions ${sql.insert({
              id,
              project_id: draft.projectId,
              title: draft.title,
              rationale: draft.rationale,
              decided_at: draft.decidedAt ?? known.find((each) => each.id === id)?.decidedAt ?? at,
              memory_id: draft.memoryId ?? null,
              source_json: JSON.stringify(draft.source),
              updated_at: at,
            })}
            ON CONFLICT (id) DO UPDATE SET title = excluded.title, rationale = excluded.rationale,
              decided_at = excluded.decided_at, memory_id = excluded.memory_id, updated_at = excluded.updated_at
          `
          if (draft.supersedes !== undefined) {
            yield* sql`
              UPDATE architecture_decisions SET superseded_by = ${id}, updated_at = ${at}
              WHERE id = ${draft.supersedes}
            `
          }
        }).pipe(sql.withTransaction, Effect.orDie)
        return (yield* decisions(draft.projectId)).find((each) => each.id === id)!
      })

      return MemoryService.of({
        list: (projectId) =>
          Effect.map(all(projectId), (memories) => ({
            memories,
            conflicts: memoryConflicts(memories),
          })),
        save,
        change,
        remove: (id) =>
          Effect.gen(function* () {
            // What it replaced stays replaced: deleting never brings an old rule back by itself.
            yield* sql`DELETE FROM memories WHERE id = ${id}`
          }).pipe(Effect.orDie),
        selection,
        exclude: (sessionId, memoryId, excluded) =>
          (excluded
            ? sql`
                INSERT OR IGNORE INTO memory_exclusions (session_id, memory_id)
                SELECT ${sessionId}, id FROM memories WHERE id = ${memoryId}
              `
            : sql`
                DELETE FROM memory_exclusions
                WHERE session_id = ${sessionId} AND memory_id = ${memoryId}
              `
          ).pipe(Effect.asVoid, Effect.orDie),
        deliveries,
        prepare,
        noticeCorrection,
        suggest,
        exportPreview,
        exportTo,
        importFrom,
        decisions,
        saveDecision,
        removeDecision: (id) =>
          sql`DELETE FROM architecture_decisions WHERE id = ${id}`.pipe(
            Effect.asVoid,
            Effect.orDie,
          ),
      })
    }),
  )
}
