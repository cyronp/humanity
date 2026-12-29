import {
  AgentProvider,
  type CliConversation,
  type LimitSample,
  NO_PROJECT_ID,
  type PlanUsage,
  PlanWindowName,
  ProjectId,
  SessionId,
  type UsageAmount,
  type UsageReport,
  type UsageSummary,
  totalTokens,
  usageModelKey,
  USAGE_TOP,
} from "@humanity/contracts"
import { Context, Effect, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { isInsideDir, isSamePath } from "../paths.ts"
import type { CliUsageRow } from "../usage/cliUsageRow.ts"

export interface TurnUsage {
  readonly id: string
  readonly sessionId: string
  readonly projectId: string
  readonly provider: AgentProvider
  readonly accountId: string | null
  readonly model: string | null
  readonly usage: UsageSummary
  readonly costUsd: number | null
  readonly durationMs: number
  readonly endedAt: string
}

export interface CliUsageFile {
  readonly path: string
  readonly size: number
  readonly mtime: number
  readonly readTo: number
  readonly state: string
}

const ROWS_PER_INSERT = 500

const ALL_USAGE = `(
  SELECT provider, model, 1 AS turns, input_tokens, output_tokens, cache_read_tokens,
    cache_creation_tokens, cost_usd, ended_at, 0 AS cli
  FROM turn_usage
  UNION ALL
  SELECT provider, model, turns, input_tokens, output_tokens, cache_read_tokens,
    cache_creation_tokens, NULL AS cost_usd, ended_at, 1 AS cli
  FROM cli_usage
)`

const TURNS = "(SELECT *, 1 AS turns FROM turn_usage)"

const AMOUNT_COLUMNS = `
  COALESCE(SUM(turns), 0) AS turns,
  COALESCE(SUM(input_tokens), 0) AS input_tokens,
  COALESCE(SUM(output_tokens), 0) AS output_tokens,
  COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
  COALESCE(SUM(cache_creation_tokens), 0) AS cache_creation_tokens,
  SUM(cost_usd) AS cost_usd
`

const AmountFields = {
  turns: Schema.Number,
  input_tokens: Schema.Number,
  output_tokens: Schema.Number,
  cache_read_tokens: Schema.Number,
  cache_creation_tokens: Schema.Number,
  cost_usd: Schema.NullOr(Schema.Number),
}

const toAmount = (row: {
  readonly turns: number
  readonly input_tokens: number
  readonly output_tokens: number
  readonly cache_read_tokens: number
  readonly cache_creation_tokens: number
  readonly cost_usd: number | null
}): UsageAmount => ({
  turns: row.turns,
  inputTokens: row.input_tokens,
  outputTokens: row.output_tokens,
  cacheReadTokens: row.cache_read_tokens,
  cacheCreationTokens: row.cache_creation_tokens,
  costUsd: row.cost_usd,
})

const EMPTY_AMOUNT: UsageAmount = {
  turns: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  costUsd: null,
}

const addCosts = (a: number | null, b: number | null): number | null =>
  a === null ? b : b === null ? a : a + b

const addAmounts = (a: UsageAmount, b: UsageAmount, fromCli: boolean): UsageAmount => ({
  turns: a.turns + b.turns,
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  cacheCreationTokens: a.cacheCreationTokens + b.cacheCreationTokens,
  costUsd: fromCli ? null : addCosts(a.costUsd, b.costUsd),
})

const topByTokens = <Row extends { readonly amount: UsageAmount }>(
  rows: Iterable<Row>,
): ReadonlyArray<Row> =>
  [...rows].sort((a, b) => totalTokens(b.amount) - totalTokens(a.amount)).slice(0, USAGE_TOP)

const mergeInto = <Row extends { readonly amount: UsageAmount }>(
  rows: Map<string, Row>,
  key: string,
  row: Row,
  fromCli: boolean,
): void => {
  const known = rows.get(key)
  rows.set(
    key,
    known === undefined ? row : { ...known, amount: addAmounts(known.amount, row.amount, fromCli) },
  )
}

interface ModelRow {
  readonly provider: AgentProvider
  readonly model: string | null
  readonly cli: number
}

const mergeModels = <Row extends ModelRow & Parameters<typeof toAmount>[0]>(
  rows: ReadonlyArray<Row>,
): UsageReport["byModel"] => {
  const groups = new Map<string, ReadonlyArray<Row>>()
  for (const row of rows) {
    const key = row.model === null ? `default:${row.provider}` : usageModelKey(row.model)
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  return topByTokens(
    [...groups.values()].map((group) => {
      const partlyPriced = group.some((row) => row.cli === 1)
      return {
        model: group[0]?.model ?? null,
        providers: [...new Set(group.map((row) => row.provider))],
        amount: group
          .map(toAmount)
          .reduce((sum, amount) => addAmounts(sum, amount, partlyPriced), EMPTY_AMOUNT),
      }
    }),
  )
}

const folderKey = (folder: string | null): string =>
  folder === null ? "" : process.platform === "win32" ? folder.toLowerCase() : folder

const TOKENS = "input_tokens + output_tokens + cache_read_tokens + cache_creation_tokens"

const Range = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  offset: Schema.String,
  provider: Schema.optional(AgentProvider),
})

const scoped = (range: { readonly provider?: AgentProvider | undefined }) =>
  range.provider === undefined
    ? { where: "", params: [] as Array<string> }
    : { where: " AND provider = ?", params: [range.provider] }

export class UsageRepo extends Context.Service<
  UsageRepo,
  {
    readonly recordTurn: (turn: TurnUsage) => Effect.Effect<void>
    readonly recordPlan: (
      provider: AgentProvider,
      accountId: string | null,
      plan: PlanUsage,
      sampledAt: string,
    ) => Effect.Effect<void>
    readonly planSamples: (since: string) => Effect.Effect<ReadonlyArray<LimitSample>>
    readonly cliFiles: Effect.Effect<ReadonlyMap<string, CliUsageFile>>
    readonly recordCli: (
      file: CliUsageFile,
      rows: ReadonlyArray<CliUsageRow>,
    ) => Effect.Effect<void>
    readonly humanityConversations: (provider: AgentProvider) => Effect.Effect<ReadonlySet<string>>
    readonly sessionTotal: (sessionId: string) => Effect.Effect<UsageAmount>
    readonly projectTotalSince: (projectId: string, since: string) => Effect.Effect<UsageAmount>
    readonly report: (options: {
      readonly from: string
      readonly to: string
      readonly utcOffsetMinutes: number
      readonly hourly?: boolean | undefined
      readonly provider?: AgentProvider | undefined
    }) => Effect.Effect<Omit<UsageReport, "cli"> & { readonly cliCounted: boolean }>
  }
>()("humanity/UsageRepo") {
  static readonly layer = Layer.effect(
    UsageRepo,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const recordTurn = (turn: TurnUsage) =>
        sql`
          INSERT INTO turn_usage ${sql.insert({
            id: turn.id,
            session_id: turn.sessionId,
            project_id: turn.projectId,
            provider: turn.provider,
            account_key: turn.accountId ?? "",
            model: turn.model,
            input_tokens: turn.usage.inputTokens,
            output_tokens: turn.usage.outputTokens,
            cache_read_tokens: turn.usage.cacheReadTokens,
            cache_creation_tokens: turn.usage.cacheCreationTokens,
            cost_usd: turn.costUsd,
            duration_ms: turn.durationMs,
            estimated: 0,
            ended_at: turn.endedAt,
          })}
          ON CONFLICT (id) DO NOTHING
        `.pipe(Effect.asVoid, Effect.orDie)

      const recordPlan = (
        provider: AgentProvider,
        accountId: string | null,
        plan: PlanUsage,
        sampledAt: string,
      ) =>
        Effect.forEach(
          [
            ["five_hour", plan.fiveHour],
            ["seven_day", plan.sevenDay],
          ] as const,
          ([window, value]) =>
            value === null
              ? Effect.void
              : sql`
                  INSERT INTO plan_usage_samples ${sql.insert({
                    provider,
                    account_key: accountId ?? "",
                    window,
                    utilization: value.utilization,
                    resets_at: value.resetsAt,
                    sampled_at: sampledAt,
                  })}
                `.pipe(Effect.asVoid),
          { discard: true },
        ).pipe(Effect.orDie)

      const findCliFiles = SqlSchema.findAll({
        Request: Schema.Void,
        Result: Schema.Struct({
          path: Schema.String,
          size: Schema.Number,
          mtime: Schema.Number,
          read_to: Schema.Number,
          state_json: Schema.String,
        }),
        execute: () => sql`SELECT path, size, mtime, read_to, state_json FROM cli_usage_files`,
      })

      const cliFiles = findCliFiles(undefined).pipe(
        Effect.map(
          (rows): ReadonlyMap<string, CliUsageFile> =>
            new Map(
              rows.map((row) => [
                row.path,
                {
                  path: row.path,
                  size: row.size,
                  mtime: row.mtime,
                  readTo: row.read_to,
                  state: row.state_json,
                },
              ]),
            ),
        ),
        Effect.orDie,
      )

      const recordCli = (file: CliUsageFile, rows: ReadonlyArray<CliUsageRow>) =>
        Effect.gen(function* () {
          const records = rows.map((row) => ({
            id: row.id,
            provider: row.provider,
            conversation_id: row.conversationId,
            folder: row.folder,
            model: row.model,
            input_tokens: row.inputTokens,
            output_tokens: row.outputTokens,
            cache_read_tokens: row.cacheReadTokens,
            cache_creation_tokens: row.cacheCreationTokens,
            turns: row.turns,
            ended_at: row.endedAt,
          }))
          for (let at = 0; at < records.length; at += ROWS_PER_INSERT) {
            const [first, ...rest] = records.slice(at, at + ROWS_PER_INSERT)
            if (first === undefined) continue
            yield* sql`
              INSERT INTO cli_usage ${sql.insert([first, ...rest])}
              ON CONFLICT (id) DO UPDATE SET
                output_tokens = MAX(output_tokens, excluded.output_tokens),
                turns = MAX(turns, excluded.turns)
            `
          }
          yield* sql`
            INSERT OR REPLACE INTO cli_usage_files ${sql.insert({
              path: file.path,
              size: file.size,
              mtime: file.mtime,
              read_to: file.readTo,
              state_json: file.state,
            })}
          `
        }).pipe(sql.withTransaction, Effect.asVoid, Effect.orDie)

      const findLinks = SqlSchema.findAll({
        Request: Schema.Void,
        Result: Schema.Struct({
          provider: AgentProvider,
          conversation_id: Schema.String,
          session_id: SessionId,
          project_id: ProjectId,
        }),
        execute: () => sql`
          SELECT parked.provider, parked.sdk_session_id AS conversation_id,
            sessions.id AS session_id, sessions.project_id
          FROM session_providers AS parked JOIN sessions ON sessions.id = parked.session_id
          UNION ALL
          SELECT 'claude-code', import_source_id, id, project_id
          FROM sessions WHERE import_source_id IS NOT NULL
          UNION ALL
          SELECT provider, sdk_session_id, id, project_id
          FROM sessions WHERE sdk_session_id IS NOT NULL
        `,
      })

      const humanityConversations = (provider: AgentProvider) =>
        findLinks(undefined).pipe(
          Effect.map(
            (rows): ReadonlySet<string> =>
              new Set(
                rows.filter((row) => row.provider === provider).map((row) => row.conversation_id),
              ),
          ),
          Effect.orDie,
        )

      const findProjectFolders = SqlSchema.findAll({
        Request: Schema.Void,
        Result: Schema.Struct({ id: ProjectId, local_path: Schema.String }),
        execute: () =>
          sql`SELECT id, local_path FROM projects WHERE id <> ${NO_PROJECT_ID} ORDER BY LENGTH(local_path) DESC`,
      })

      const byCliConversation = SqlSchema.findAll({
        Request: Range,
        Result: Schema.Struct({
          provider: AgentProvider,
          conversation_id: Schema.String,
          folder: Schema.NullOr(Schema.String),
          last_at: Schema.String,
          ...AmountFields,
        }),
        execute: (range) =>
          sql.unsafe(
            `SELECT provider, conversation_id, folder, MAX(ended_at) AS last_at, ${AMOUNT_COLUMNS} FROM (SELECT *, NULL AS cost_usd FROM cli_usage) WHERE ended_at >= ? AND ended_at < ?${scoped(range).where} GROUP BY provider, conversation_id, folder ORDER BY SUM(${TOKENS}) DESC`,
            [range.from, range.to, ...scoped(range).params],
          ),
      })

      const byDay = SqlSchema.findAll({
        Request: Range,
        Result: Schema.Struct({ day: Schema.String, provider: AgentProvider, ...AmountFields }),
        execute: (range) =>
          sql.unsafe(
            `SELECT date(ended_at, ?) AS day, provider, ${AMOUNT_COLUMNS} FROM ${ALL_USAGE} WHERE ended_at >= ? AND ended_at < ?${scoped(range).where} GROUP BY day, provider ORDER BY day, provider`,
            [range.offset, range.from, range.to, ...scoped(range).params],
          ),
      })
      const byHour = SqlSchema.findAll({
        Request: Range,
        Result: Schema.Struct({ hour: Schema.String, provider: AgentProvider, ...AmountFields }),
        execute: (range) =>
          sql.unsafe(
            `SELECT strftime('%Y-%m-%dT%H', ended_at, ?) AS hour, provider, ${AMOUNT_COLUMNS} FROM ${ALL_USAGE} WHERE ended_at >= ? AND ended_at < ?${scoped(range).where} GROUP BY hour, provider ORDER BY hour, provider`,
            [range.offset, range.from, range.to, ...scoped(range).params],
          ),
      })
      const byProvider = SqlSchema.findAll({
        Request: Range,
        Result: Schema.Struct({ provider: AgentProvider, ...AmountFields }),
        execute: ({ from, to }) =>
          sql.unsafe(
            `SELECT provider, ${AMOUNT_COLUMNS} FROM ${ALL_USAGE} WHERE ended_at >= ? AND ended_at < ? GROUP BY provider ORDER BY SUM(${TOKENS}) DESC`,
            [from, to],
          ),
      })
      const byModel = SqlSchema.findAll({
        Request: Range,
        Result: Schema.Struct({
          provider: AgentProvider,
          model: Schema.NullOr(Schema.String),
          cli: Schema.Number,
          ...AmountFields,
        }),
        execute: (range) =>
          sql.unsafe(
            `SELECT provider, model, ${AMOUNT_COLUMNS}, MAX(cli) AS cli FROM ${ALL_USAGE} WHERE ended_at >= ? AND ended_at < ?${scoped(range).where} GROUP BY provider, model HAVING SUM(${TOKENS}) > 0 ORDER BY SUM(${TOKENS}) DESC`,
            [range.from, range.to, ...scoped(range).params],
          ),
      })
      const bySession = SqlSchema.findAll({
        Request: Range,
        Result: Schema.Struct({ session_id: SessionId, project_id: ProjectId, ...AmountFields }),
        execute: (range) =>
          sql.unsafe(
            `SELECT session_id, project_id, ${AMOUNT_COLUMNS} FROM ${TURNS} WHERE ended_at >= ? AND ended_at < ?${scoped(range).where} GROUP BY session_id, project_id`,
            [range.from, range.to, ...scoped(range).params],
          ),
      })
      const totals = SqlSchema.findAll({
        Request: Range,
        Result: Schema.Struct({ ...AmountFields, cli: Schema.NullOr(Schema.Number) }),
        execute: (range) =>
          sql.unsafe(
            `SELECT ${AMOUNT_COLUMNS}, MAX(cli) AS cli FROM ${ALL_USAGE} WHERE ended_at >= ? AND ended_at < ?${scoped(range).where}`,
            [range.from, range.to, ...scoped(range).params],
          ),
      })
      const findPlanSamples = SqlSchema.findAll({
        Request: Schema.String,
        Result: Schema.Struct({
          provider: AgentProvider,
          account_key: Schema.String,
          window: PlanWindowName,
          utilization: Schema.Number,
          resets_at: Schema.NullOr(Schema.String),
          sampled_at: Schema.String,
        }),
        execute: (since) =>
          sql`SELECT provider, account_key, window, utilization, resets_at, sampled_at FROM plan_usage_samples WHERE sampled_at >= ${since} ORDER BY sampled_at`,
      })
      const planSamples = (since: string) =>
        findPlanSamples(since).pipe(
          Effect.map((rows) =>
            rows.map((row): LimitSample => ({
              provider: row.provider,
              accountKey: row.account_key,
              window: row.window,
              utilization: row.utilization,
              resetsAt: row.resets_at,
              sampledAt: row.sampled_at,
            })),
          ),
          Effect.orDie,
        )

      const latestPlanSamples = SqlSchema.findAll({
        Request: Schema.Void,
        Result: Schema.Struct({
          provider: AgentProvider,
          account_key: Schema.String,
          window: PlanWindowName,
          utilization: Schema.Number,
          resets_at: Schema.NullOr(Schema.String),
          sampled_at: Schema.String,
        }),
        execute: () =>
          sql`
            SELECT sample.provider, sample.account_key, sample.window, sample.utilization,
              sample.resets_at, sample.sampled_at
            FROM plan_usage_samples AS sample
            JOIN (
              SELECT provider, account_key, window, MAX(sampled_at) AS latest
              FROM plan_usage_samples
              GROUP BY provider, account_key, window
            ) AS newest
              ON newest.provider = sample.provider
              AND newest.account_key = sample.account_key
              AND newest.window = sample.window
              AND newest.latest = sample.sampled_at
            GROUP BY sample.provider, sample.account_key, sample.window
            ORDER BY sample.provider, sample.account_key, sample.window
          `,
      })

      const offsetOf = (minutes: number) => {
        const rounded = Math.round(Number.isFinite(minutes) ? minutes : 0)
        return `${rounded >= 0 ? "+" : "-"}${Math.abs(rounded)} minutes`
      }

      type SessionRow = UsageReport["bySession"][number]
      type ProjectRow = UsageReport["byProject"][number]

      const breakdown = (range: typeof Range.Type) =>
        Effect.gen(function* () {
          const links = new Map(
            (yield* findLinks(undefined)).map((link) => [
              `${link.provider}:${link.conversation_id}`,
              link,
            ]),
          )
          const folders = yield* findProjectFolders(undefined)
          const projectAt = (folder: string | null) =>
            folder === null
              ? undefined
              : folders.find(
                  ({ local_path }) =>
                    isSamePath(local_path, folder) || isInsideDir(local_path, folder),
                )?.id

          const sessions = new Map<string, SessionRow>()
          const projects = new Map<string, ProjectRow>()
          const add = (key: string, row: SessionRow, folder: string | null, fromCli: boolean) => {
            mergeInto(sessions, key, row, fromCli)
            const { projectId, amount } = row
            mergeInto(
              projects,
              projectId === null ? `folder:${folderKey(folder)}` : `project:${projectId}`,
              { projectId, folder: projectId === null ? folder : null, amount },
              fromCli,
            )
          }

          for (const row of yield* bySession(range)) {
            const { session_id: sessionId, project_id: projectId } = row
            add(
              `thread:${sessionId}`,
              { sessionId, projectId, cli: null, amount: toAmount(row) },
              null,
              false,
            )
          }
          const conversations = new Map<
            string,
            CliConversation & { readonly amount: UsageAmount }
          >()
          for (const row of yield* byCliConversation(range)) {
            const { provider, conversation_id: conversationId, folder, last_at: lastAt } = row
            const key = `${provider}:${conversationId}`
            const known = conversations.get(key)
            conversations.set(
              key,
              known === undefined
                ? { conversationId, provider, folder, lastAt, amount: toAmount(row) }
                : {
                    ...known,
                    lastAt: known.lastAt > lastAt ? known.lastAt : lastAt,
                    amount: addAmounts(known.amount, toAmount(row), true),
                  },
            )
          }
          for (const [key, { amount, ...cli }] of conversations) {
            const link = links.get(key)
            add(
              link === undefined ? `cli:${key}` : `thread:${link.session_id}`,
              {
                sessionId: link?.session_id ?? null,
                projectId: link?.project_id ?? projectAt(cli.folder) ?? null,
                cli: link === undefined ? cli : null,
                amount,
              },
              cli.folder,
              true,
            )
          }
          return {
            threads: sessions.size,
            bySession: topByTokens(sessions.values()),
            byProject: topByTokens(projects.values()),
          }
        })

      const report = (options: {
        readonly from: string
        readonly to: string
        readonly utcOffsetMinutes: number
        readonly hourly?: boolean | undefined
        readonly provider?: AgentProvider | undefined
      }) =>
        Effect.gen(function* () {
          const range = {
            from: options.from,
            to: options.to,
            offset: offsetOf(options.utcOffsetMinutes),
            provider: options.provider,
          }
          const [total] = yield* totals(range)
          const { threads, bySession, byProject } = yield* breakdown(range)
          return {
            from: options.from,
            to: options.to,
            totals:
              total === undefined
                ? {
                    turns: 0,
                    inputTokens: 0,
                    outputTokens: 0,
                    cacheReadTokens: 0,
                    cacheCreationTokens: 0,
                    costUsd: null,
                  }
                : toAmount(total),
            threads,
            cliCounted: total?.cli === 1,
            byDay: (yield* byDay(range)).map((row) => ({
              day: row.day,
              provider: row.provider,
              amount: toAmount(row),
            })),
            byHour:
              options.hourly === true
                ? (yield* byHour(range)).map((row) => ({
                    hour: row.hour,
                    provider: row.provider,
                    amount: toAmount(row),
                  }))
                : [],
            byProvider: (yield* byProvider({ ...range, provider: undefined })).map((row) => ({
              provider: row.provider,
              amount: toAmount(row),
            })),
            byModel: mergeModels(yield* byModel(range)),
            byProject,
            bySession,
            limits: (yield* latestPlanSamples(undefined)).map((row) => ({
              provider: row.provider,
              accountKey: row.account_key,
              window: row.window,
              utilization: row.utilization,
              resetsAt: row.resets_at,
              sampledAt: row.sampled_at,
            })),
          }
        }).pipe(Effect.orDie)

      const findSessionTotal = SqlSchema.findAll({
        Request: Schema.String,
        Result: Schema.Struct(AmountFields),
        execute: (sessionId) =>
          sql.unsafe(`SELECT ${AMOUNT_COLUMNS} FROM ${TURNS} WHERE session_id = ?`, [sessionId]),
      })

      const findProjectSince = SqlSchema.findAll({
        Request: Schema.Struct({ projectId: Schema.String, since: Schema.String }),
        Result: Schema.Struct(AmountFields),
        execute: ({ projectId, since }) =>
          sql.unsafe(
            `SELECT ${AMOUNT_COLUMNS} FROM ${TURNS} WHERE project_id = ? AND ended_at >= ?`,
            [projectId, since],
          ),
      })

      const projectTotalSince = (projectId: string, since: string) =>
        findProjectSince({ projectId, since }).pipe(
          Effect.map(([row]) => (row === undefined ? EMPTY_AMOUNT : toAmount(row))),
          Effect.orDie,
        )

      const sessionTotal = (sessionId: string) =>
        findSessionTotal(sessionId).pipe(
          Effect.map(([row]) =>
            row === undefined
              ? {
                  turns: 0,
                  inputTokens: 0,
                  outputTokens: 0,
                  cacheReadTokens: 0,
                  cacheCreationTokens: 0,
                  costUsd: null,
                }
              : toAmount(row),
          ),
          Effect.orDie,
        )

      return UsageRepo.of({
        recordTurn,
        recordPlan,
        planSamples,
        cliFiles,
        recordCli,
        humanityConversations,
        report,
        sessionTotal,
        projectTotalSince,
      })
    }),
  )
}
