import {
  activityOf,
  type Approval,
  type Briefing,
  briefingEntries,
  type BriefingEntry,
  ChecksResult,
  ciStateOf,
  describeChecksResult,
  forgeTerms,
  MessageContent,
  type PullRequestFeed,
  type Session,
} from "@humanity/contracts"
import { Context, Effect, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { SessionRepo } from "../db/SessionRepo.ts"
import { ApprovalService } from "./ApprovalService.ts"
import { PreferencesService } from "./PreferencesService.ts"
import { PullRequestService } from "./PullRequestService.ts"

const LONGEST_AWAY_MS = 14 * 24 * 3_600_000
const TEXT = 300

const excerpt = (text: string) => {
  const line = text.trim().replace(/\s+/g, " ")
  return line.length <= TEXT ? line : `${line.slice(0, TEXT - 1)}…`
}

const later = (first: string, second: string | null) =>
  second !== null && second > first ? second : first

const checksFinishedAt = (feed: PullRequestFeed) =>
  feed.checks.reduce<string | null>(
    (latest, check) =>
      check.finishedAt !== null && (latest === null || check.finishedAt > latest)
        ? check.finishedAt
        : latest,
    null,
  )

/** What a thread's pull request has to say, from the answer Humanity last had of it. */
export const pullRequestEntries = (
  base: Pick<BriefingEntry, "sessionId" | "projectId" | "threadTitle">,
  feed: PullRequestFeed | undefined,
): ReadonlyArray<BriefingEntry> => {
  const pullRequest = feed?.pullRequest
  if (feed === undefined || pullRequest == null) return []
  const { noun, symbol } = forgeTerms(pullRequest.forge)
  const name = `${noun} ${symbol}${pullRequest.number}`
  const entry = (id: string, text: string, at: string): BriefingEntry => ({
    ...base,
    id: `pr:${base.sessionId}:${id}`,
    kind: "pull_request",
    text: excerpt(text),
    messageId: null,
    at,
    unresolved: false,
  })
  if (pullRequest.state === "merged") {
    return [
      entry("merged", `The ${name} was merged.`, pullRequest.mergedAt ?? pullRequest.createdAt),
    ]
  }
  if (pullRequest.state === "closed") return []
  const ci = ciStateOf(feed.checks.map((check) => check.status))
  const finished = checksFinishedAt(feed)
  const comment = feed.comments
    .filter((each) => each.author !== pullRequest.author && each.body.trim() !== "")
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
    .at(-1)
  return [
    ...(ci === "failing" && finished !== null
      ? [entry("ci", `Checks failed on the ${name}.`, finished)]
      : ci === "passing" && finished !== null
        ? [entry("ci", `Checks passed on the ${name}.`, finished)]
        : []),
    ...(comment === undefined
      ? []
      : [
          entry(
            `comment:${comment.id}`,
            `${comment.author} commented on the ${name}: ${comment.body}`,
            comment.createdAt,
          ),
        ]),
  ]
}

const waitingText = (approval: Approval) =>
  approval._tag === "change"
    ? `Waits for you: change ${approval.change.filePath}`
    : `Waits for you: ${activityOf(approval.confirmation.toolName, approval.confirmation.input)}`

export class BriefingService extends Context.Service<
  BriefingService,
  {
    readonly get: Effect.Effect<Briefing>
    readonly acknowledge: (at: string) => Effect.Effect<Briefing>
  }
>()("humanity/BriefingService") {
  static readonly layer = Layer.effect(
    BriefingService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const repo = yield* SessionRepo
      const approvals = yield* ApprovalService
      const pullRequests = yield* PullRequestService
      const preferences = yield* PreferencesService

      const findTurns = SqlSchema.findAll({
        Request: Schema.String,
        Result: Schema.Struct({
          id: Schema.String,
          session_id: Schema.String,
          normalized_json: Schema.fromJsonString(MessageContent),
          created_at: Schema.String,
          answer: Schema.NullOr(Schema.String),
        }),
        execute: (since) => sql`
          SELECT m.id, m.session_id, m.normalized_json, m.created_at, (
            SELECT normalized_json FROM messages a
            WHERE a.session_id = m.session_id AND a.role = 'assistant' AND a.rowid < m.rowid
            ORDER BY a.rowid DESC LIMIT 1
          ) AS answer
          FROM messages m
          WHERE m.role = 'result' AND m.created_at > ${since}
            AND m.rowid = (
              SELECT MAX(rowid) FROM messages WHERE session_id = m.session_id AND role = 'result'
            )
        `,
      })

      const findChecks = SqlSchema.findAll({
        Request: Schema.String,
        Result: Schema.Struct({
          id: Schema.String,
          session_id: Schema.String,
          message_id: Schema.NullOr(Schema.String),
          ended_at: Schema.String,
          results_json: Schema.fromJsonString(Schema.Array(ChecksResult)),
        }),
        execute: (since) => sql`
          SELECT id, session_id, message_id, ended_at, results_json FROM check_runs
          WHERE rowid IN (SELECT MAX(rowid) FROM check_runs GROUP BY session_id)
            AND ended_at > ${since}
        `,
      })

      const decodeAnswer = Schema.decodeUnknownOption(Schema.fromJsonString(MessageContent))
      const answerOf = (json: string | null): string => {
        const content = json === null ? undefined : decodeAnswer(json)
        if (content === undefined || content._tag === "None") return ""
        const { value } = content
        if (value._tag !== "assistant") return ""
        return value.blocks.findLast((block) => block._tag === "text")?.text ?? ""
      }

      const get = Effect.gen(function* () {
        const acknowledgedAt = yield* preferences.briefingRead
        const since = later(new Date(Date.now() - LONGEST_AWAY_MS).toISOString(), acknowledgedAt)
        const sessions = new Map<string, Session>(
          (yield* repo.listAll)
            .filter((each) => each.archivedAt == null)
            .map((each) => [each.id, each]),
        )
        const baseOf = (id: string) => {
          const session = sessions.get(id)
          return session === undefined
            ? undefined
            : {
                sessionId: session.id,
                projectId: session.projectId,
                threadTitle: session.title,
              }
        }
        const entries: Array<BriefingEntry> = []
        for (const approval of yield* approvals.listPending) {
          const own = approval._tag === "change" ? approval.change : approval.confirmation
          const base = baseOf(own.sessionId)
          if (base === undefined) continue
          entries.push({
            ...base,
            id: `waiting:${own.id}`,
            kind: "waiting",
            text: excerpt(waitingText(approval)),
            messageId: null,
            at: own.createdAt,
            unresolved: true,
          })
        }
        for (const row of yield* findTurns(since).pipe(Effect.orDie)) {
          const base = baseOf(row.session_id)
          const content = row.normalized_json
          // The human stopped it, so there is nothing to tell them.
          if (
            base === undefined ||
            content._tag !== "result" ||
            sessions.get(row.session_id)?.status === "interrupted"
          ) {
            continue
          }
          entries.push({
            ...base,
            id: `turn:${row.id}`,
            kind: content.isError ? "failed" : "completed",
            text: excerpt(
              content.isError
                ? (content.text ?? "The turn failed.")
                : answerOf(row.answer) || "The turn ended.",
            ),
            messageId: row.id,
            at: row.created_at,
            unresolved: false,
          })
        }
        for (const row of yield* findChecks(since).pipe(Effect.orDie)) {
          const base = baseOf(row.session_id)
          const bad = row.results_json.filter((result) => result.outcome !== "passed")
          if (base === undefined || row.results_json.length === 0) continue
          entries.push({
            ...base,
            id: `checks:${row.id}`,
            kind: "checks",
            text:
              bad.length === 0
                ? "The checks passed."
                : excerpt(`${bad.map(describeChecksResult).join(", ")}.`),
            messageId: row.message_id,
            at: row.ended_at,
            unresolved: false,
          })
        }
        const lookup = yield* pullRequests.projectLookup
        const feeds = yield* Effect.forEach(
          sessions.values(),
          (session) => Effect.map(lookup.feed(session), (feed) => [session, feed] as const),
          { concurrency: 4 },
        )
        const told = new Set<string>()
        for (const [session, feed] of feeds) {
          const url = feed?.pullRequest?.url
          if (url === undefined || told.has(url)) continue
          told.add(url)
          entries.push(...pullRequestEntries(baseOf(session.id)!, feed))
        }
        return {
          acknowledgedAt,
          entries: briefingEntries(
            entries.filter((entry) => entry.unresolved || entry.at > since),
            acknowledgedAt,
          ),
        }
      })

      return BriefingService.of({
        get,
        acknowledge: (at) =>
          Effect.gen(function* () {
            // Only as far as was shown: what came in between stays unread.
            const known = yield* preferences.briefingRead
            const latest = new Date(Math.min(Date.parse(at) || 0, Date.now())).toISOString()
            if (known === null || latest > known) yield* preferences.setBriefingRead(latest)
            return yield* get
          }),
      })
    }),
  )
}
