import {
  CheckRevision,
  type CheckRun,
  ChecksResult,
  ChecksTrigger,
  type CheckSuite,
  type ProofOfWork,
  type RequirementChange,
  type ProofRequirement,
  type Session,
  maskCommandSecrets,
} from "@humanity/contracts"
import { DateTime, Effect, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { createHash, randomUUID } from "node:crypto"
import { GitService } from "../services/GitService.ts"
import { runSuite, type SuiteRunner } from "../services/sessionScripts.ts"
import { checkRevision } from "./revision.ts"

const now = Effect.map(DateTime.now, DateTime.formatIso)
const definition = (suite: CheckSuite) => createHash("sha256").update(suite.command).digest("hex")

const Row = Schema.Struct({
  id: Schema.String,
  message_id: Schema.NullOr(Schema.String),
  trigger: ChecksTrigger,
  started_at: Schema.String,
  ended_at: Schema.NullOr(Schema.String),
  revision_json: Schema.NullOr(Schema.fromJsonString(CheckRevision)),
  final_revision_json: Schema.NullOr(Schema.fromJsonString(CheckRevision)),
  suites_json: Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        definition: Schema.String,
      }),
    ),
  ),
  results_json: Schema.fromJsonString(Schema.Array(ChecksResult)),
})

const freshness = (row: typeof Row.Type, current: CheckRevision | null): CheckRun["freshness"] => {
  const start = row.revision_json
  const end = row.final_revision_json
  if (!start || !end || !current) return "unknown"
  return start.fingerprint === end.fingerprint && start.fingerprint === current.fingerprint
    ? "current"
    : "outdated"
}

// Keep a bounded, masked excerpt for closed terminals and non-interactive shells.
const evidence = (result: ChecksResult): ChecksResult => ({
  ...result,
  command: maskCommandSecrets(result.command),
  output: maskCommandSecrets(result.output).slice(-2048),
})

export const makeProofOfWork = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const git = yield* GitService
  // An unfinished row from a previous daemon has no live execution.
  const running = new Set<string>()

  const run = (
    runner: SuiteRunner,
    session: Session,
    suites: ReadonlyArray<CheckSuite>,
    patterns: ReadonlyArray<string>,
    trigger: ChecksTrigger,
    resultId?: string,
  ) =>
    Effect.suspend(() => {
      const id = randomUUID()
      return Effect.gen(function* () {
        const capture = checkRevision(git, runner.cwd, patterns)
        const before = yield* capture
        const startedAt = yield* now
        const definitions = suites.map((suite) => ({
          name: suite.name,
          definition: definition(suite),
        }))
        yield* sql`
          INSERT INTO check_runs (id, session_id, message_id, trigger, started_at, revision_json, suites_json)
          VALUES (${id}, ${session.id}, COALESCE(${resultId ?? null}, (
            SELECT id FROM messages WHERE session_id = ${session.id} AND role IN ('user', 'result')
            ORDER BY rowid DESC LIMIT 1
          )), ${trigger}, ${startedAt}, ${before === null ? null : JSON.stringify(before)}, ${JSON.stringify(definitions)})
        `
        const results: ChecksResult[] = []
        const saved: ChecksResult[] = []
        running.add(id)
        for (const suite of suites) {
          const result = yield* runSuite(runner, session.id, suite)
          results.push(result)
          saved.push(evidence(result))
          yield* sql`UPDATE check_runs SET results_json = ${JSON.stringify(saved)} WHERE id = ${id}`
        }
        const after = yield* capture
        yield* sql`
          UPDATE check_runs SET ended_at = ${yield* now},
            final_revision_json = ${after === null ? null : JSON.stringify(after)}
          WHERE id = ${id}
        `
        return results
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            running.delete(id)
          }),
        ),
      )
    })

  const changeRequirement = (
    session: Session,
    change: RequirementChange,
    patterns: ReadonlyArray<string>,
  ) =>
    Effect.gen(function* () {
      if (change._tag === "Add") {
        yield* sql`INSERT INTO proof_requirements ${sql.insert({
          id: randomUUID(),
          session_id: session.id,
          text: change.text,
          suite: change.suite,
          image_id: change.imageId,
        })}`
      } else if (change._tag === "Remove") {
        yield* sql`DELETE FROM proof_requirements WHERE id = ${change.id} AND session_id = ${session.id}`
      } else {
        const revision = change.confirmed
          ? yield* checkRevision(git, session.worktreePath, patterns)
          : null
        yield* sql`UPDATE proof_requirements
          SET reviewed_at = ${change.confirmed ? yield* now : null}, fingerprint = ${revision?.fingerprint ?? null}
          WHERE id = ${change.id} AND session_id = ${session.id}`
      }
    }).pipe(Effect.orDie)

  const recent = SqlSchema.findAll({
    Request: Schema.Struct({ sessionId: Schema.String, names: Schema.String }),
    Result: Row,
    // Also keep the latest result for rarely run suites, even after many unrelated retries.
    execute: ({ sessionId, names }) => sql`
      SELECT * FROM check_runs WHERE rowid IN (
        SELECT rowid FROM (SELECT rowid FROM check_runs WHERE session_id = ${sessionId} ORDER BY rowid DESC LIMIT 20)
        UNION
        SELECT MAX(r.rowid) FROM check_runs r, json_each(r.suites_json) suite
        WHERE r.session_id = ${sessionId}
          AND json_extract(suite.value, '$.name') IN (SELECT value FROM json_each(${names}))
        GROUP BY json_extract(suite.value, '$.name')
      ) ORDER BY rowid DESC
    `,
  })

  const report = (
    session: Session,
    suites: ReadonlyArray<CheckSuite>,
    patterns: ReadonlyArray<string>,
  ) =>
    Effect.gen(function* (): Effect.fn.Return<ProofOfWork> {
      const rows = yield* recent({
        sessionId: session.id,
        names: JSON.stringify(suites.map((s) => s.name)),
      }).pipe(Effect.orDie)
      const requirements = yield* sql<{
        id: string
        text: string
        suite: string | null
        image_id: string | null
        reviewed_at: string | null
        fingerprint: string | null
      }>`SELECT * FROM proof_requirements WHERE session_id = ${session.id} ORDER BY rowid`.pipe(
        Effect.orDie,
      )
      const revision =
        rows.length === 0 && !requirements.some((item) => item.reviewed_at)
          ? null
          : yield* checkRevision(git, session.worktreePath, patterns)
      const current = new Map(suites.map((suite) => [suite.name, definition(suite)]))
      return {
        checkedAt: yield* now,
        requirements: requirements.map((item): ProofRequirement => ({
          id: item.id,
          text: item.text,
          suite: item.suite,
          imageId: item.image_id,
          reviewedAt: item.reviewed_at,
          review: !item.reviewed_at
            ? "pending"
            : !item.fingerprint || !revision
              ? "unknown"
              : item.fingerprint === revision.fingerprint
                ? "confirmed"
                : "outdated",
        })),
        runs: rows.map((row): CheckRun => ({
          id: row.id,
          messageId: row.message_id,
          trigger: row.trigger,
          startedAt: row.started_at,
          endedAt: row.ended_at,
          state:
            row.ended_at !== null ? "completed" : running.has(row.id) ? "running" : "interrupted",
          revision: row.revision_json,
          freshness: freshness(row, revision),
          suites: row.suites_json.map((suite, index) => ({
            name: suite.name,
            definitionChanged: current.get(suite.name) !== suite.definition,
            result: row.results_json[index] ?? null,
          })),
        })),
      }
    })

  return { run, report, changeRequirement }
})
