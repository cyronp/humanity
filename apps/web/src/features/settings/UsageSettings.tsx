import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type AccountUsage,
  type AgentProvider,
  DEFAULT_ACCOUNT,
  plural,
  PROVIDER_NAMES,
  totalTokens,
  type UsageAmount,
  type UsageReport,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { RefreshCw, Target } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { threadProjectsAtom } from "@/features/projects/atoms"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { useProviderAccounts } from "@/features/providers/useProviderModels"
import { useNow } from "@/lib/elapsed"
import { usagePace } from "@/features/session/pace"
import { accountLimitsAtom, allSessionsAtom, usageReportAtom } from "@/features/session/atoms"
import { planRows, type PlanRow, otherAccountRows } from "@/features/session/usage"
import { ToolOffer } from "@/features/workflow/ToolOffer"
import { describeCause } from "@/lib/errors"
import { Hint } from "@/components/Hint"
import { IconButton } from "@/components/IconButton"
import {
  chartProviders,
  folderName,
  formatDay,
  formatAgo,
  formatCost,
  formatCount,
  formatShare,
  formatSpan,
  limitAccounts,
  providersIn,
  rangeOf,
  shareOf,
  storedRange,
  storeRange,
  tokenSeries,
  usageModelName,
  USAGE_RANGES,
  type UsageRange,
  type UsageRangeId,
  WINDOW_LABEL,
} from "@/features/usage/usage"
import { LimitForecast, useForecasts } from "@/features/usage/LimitForecasts"
import { closeSettings, openSettings } from "./settings.ts"
import { SettingsFrame, SettingsScroll } from "./SettingsLayout.tsx"

const PROVIDER_COLOR: Record<AgentProvider, string> = {
  "claude-code": "#D97757",
  codex: "var(--foreground)",
  kiro: "#9046FF",
  // Not its brand blue, which some color-blind people can't tell from Kiro's purple.
  antigravity: "#0FA3A3",
}

const providerConfig: ChartConfig = Object.fromEntries(
  (Object.keys(PROVIDER_COLOR) as Array<AgentProvider>).map((provider) => [
    provider,
    { label: PROVIDER_NAMES[provider], color: PROVIDER_COLOR[provider] },
  ]),
)

const TOP_ROWS = 5
const ALL = "all"
const CLI_POLL_MS = 3_000

const bucketLabel = (bucket: unknown): string => {
  const text = String(bucket)
  const hour = /T(\d{2})$/.exec(text)
  if (hour !== null) return `${hour[1]}:00`
  const parsed = new Date(`${text}T12:00:00`)
  return Number.isNaN(parsed.getTime())
    ? text
    : parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

type Loaded =
  | {
      readonly request: string
      readonly range: UsageRange
      readonly provider: AgentProvider | undefined
      readonly report: UsageReport
      readonly at: number
    }
  | { readonly request: string; readonly error: string }

export function UsageSettings() {
  const load = useAtomSet(usageReportAtom, { mode: "promiseExit" })
  const [rangeId, setRangeId] = useState<UsageRangeId>(storedRange)
  const [provider, setProvider] = useState<AgentProvider>()
  const [reloads, setReloads] = useState(0)
  const loadLimits = useAtomSet(accountLimitsAtom, { mode: "promiseExit" })
  const [liveLimits, setLiveLimits] = useState<ReadonlyArray<AccountUsage>>([])
  const [limitsError, setLimitsError] = useState(false)
  useEffect(() => {
    let current = true
    const refresh = async (force: boolean) => {
      const result = await loadLimits({ payload: { refresh: force } })
      if (!current) return
      setLimitsError(Exit.isFailure(result))
      if (Exit.isSuccess(result)) setLiveLimits(result.value)
    }
    void refresh(reloads > 0)
    const timer = setInterval(() => {
      if (!document.hidden) void refresh(false)
    }, 120000)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [loadLimits, reloads])
  const [polls, setPolls] = useState(0)
  const [loaded, setLoaded] = useState<Loaded>()
  const request = `${rangeId}:${provider ?? ""}:${reloads}`

  useEffect(() => {
    let current = true
    const range = rangeOf(rangeId, new Date())
    void load({
      payload: {
        from: range.from,
        to: range.to,
        utcOffsetMinutes: -new Date().getTimezoneOffset(),
        hourly: range.hourly,
        ...(provider === undefined ? {} : { provider }),
      },
    }).then((exit) => {
      if (!current) return
      setLoaded(
        Exit.isSuccess(exit)
          ? { request, range, provider, report: exit.value, at: Date.now() }
          : { request, error: describeCause(exit.cause) },
      )
    })
    return () => {
      current = false
    }
  }, [load, rangeId, provider, request, polls])

  const readingCli = loaded !== undefined && "report" in loaded && loaded.report.cli.reading
  useEffect(() => {
    if (!readingCli) return
    const timer = setTimeout(() => setPolls((count) => count + 1), CLI_POLL_MS)
    return () => clearTimeout(timer)
  }, [readingCli, loaded])

  const pick = (value: string) => {
    const next = USAGE_RANGES.find((each) => each.id === value)?.id
    if (next === undefined) return
    setRangeId(next)
    storeRange(next)
  }

  const loading = loaded?.request !== request

  const providers =
    loaded === undefined || "error" in loaded
      ? provider === undefined
        ? []
        : [provider]
      : withSelected(
          [
            ...new Set([
              ...providersIn(loaded.report),
              ...liveLimits.filter((a) => a.plan).map((a) => a.provider),
            ]),
          ],
          provider,
        )

  return (
    <SettingsFrame
      id="settings-usage"
      title="Usage"
      item={
        <IconButton
          variant="ghost"
          size="icon-sm"
          className="ml-auto rounded-full text-muted-foreground"
          label="Refresh usage"
          disabled={loading}
          onClick={() => setReloads((count) => count + 1)}
        >
          <RefreshCw className={cn(loading && "animate-spin")} />
        </IconButton>
      }
    >
      <SettingsScroll className="gap-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {providers.length > 1 || provider !== undefined ? (
            <ToggleGroup
              type="single"
              aria-label="Provider"
              className="max-w-full flex-wrap"
              value={provider ?? ALL}
              onValueChange={(value) => {
                if (value !== "") setProvider(providers.find((each) => each === value))
              }}
            >
              <ToggleGroupItem value={ALL}>All</ToggleGroupItem>
              {providers.map((each) => (
                <ToggleGroupItem key={each} value={each}>
                  {PROVIDER_NAMES[each]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : null}
          <ToggleGroup type="single" aria-label="Range" value={rangeId} onValueChange={pick}>
            {USAGE_RANGES.map((each) => (
              <ToggleGroupItem key={each.id} value={each.id}>
                {each.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        {loaded === undefined ? (
          <p className="flex items-center gap-2 text-2sm text-muted-foreground">
            <Spinner /> Adding up the turns…
          </p>
        ) : "error" in loaded ? (
          <p role="alert" className="text-2sm text-destructive">
            {loaded.error}
          </p>
        ) : (
          <div
            aria-busy={loading}
            className={cn(
              "flex flex-col gap-7 transition-opacity",
              loading && "opacity-50 delay-150",
            )}
          >
            <div className="flex flex-wrap gap-x-10 gap-y-6">
              <Summary report={loaded.report} />
              <Limits report={loaded.report} live={liveLimits} provider={provider} />
              {limitsError && (
                <p className="text-xs text-muted-foreground">
                  Could not refresh limits. Showing the last available readings.
                </p>
              )}
            </div>
            <ToolOffer
              tool="outcomes"
              icon={<Target />}
              action="Show"
              onTurnedOn={() => openSettings("outcomes")}
              className="border py-0.5 pr-1.5 pl-3.5 smooth-12"
            >
              See which model does best on your work, by your own checks.
            </ToolOffer>
            <Report report={loaded.report} range={loaded.range} provider={loaded.provider} />
          </div>
        )}
      </SettingsScroll>
    </SettingsFrame>
  )
}

const withSelected = (
  providers: ReadonlyArray<AgentProvider>,
  selected: AgentProvider | undefined,
): ReadonlyArray<AgentProvider> =>
  selected === undefined || providers.includes(selected) ? providers : [...providers, selected]

function Summary({ report }: { readonly report: UsageReport }) {
  const cost = formatCost(report.totals)
  const others = report.byDay.some((entry) => entry.provider !== "claude-code")
  return (
    <section aria-label="Total" className="min-w-0 flex-[1_1_12rem]">
      <p className="flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold tracking-tight">
          {formatCount(totalTokens(report.totals))}
        </span>
        <span className="text-2sm text-muted-foreground">tokens</span>
      </p>
      <p className="text-2sm text-muted-foreground">
        {report.threads.toLocaleString()} {report.threads === 1 ? "thread" : "threads"}
        {cost !== undefined &&
          ` · ${cost}${report.cli.counted ? " from Claude Code in Humanity" : others ? " from Claude Code" : ""}`}
      </p>
      {report.cli.reading && (
        <p role="status" className="flex items-center gap-2 pt-1.5 text-xs text-muted-foreground">
          <Spinner className="size-3.5" /> Still adding your CLI history…
        </p>
      )}
    </section>
  )
}

function Report({
  report,
  range,
  provider,
}: {
  readonly report: UsageReport
  readonly range: UsageRange
  readonly provider: AgentProvider | undefined
}) {
  const series = useMemo(() => tokenSeries(report, range), [report, range])
  const providers = chartProviders(report, range)
  const tokensOf = (each: AgentProvider): number =>
    series.reduce((sum, row) => sum + (row[each] ?? 0), 0)

  if (totalTokens(report.totals) === 0 && report.totals.turns === 0) {
    return (
      <div className="flex flex-col items-center gap-1 py-10 text-center text-2sm text-muted-foreground">
        <p>
          {provider === undefined || providersIn(report).length === 0
            ? "No turns in this range yet."
            : `No turns on ${PROVIDER_NAMES[provider]} in this range.`}
        </p>
        <p className="text-xs">Includes turns you run in the CLIs.</p>
      </div>
    )
  }

  return (
    <>
      <section className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-2sm font-medium">
            {range.hourly ? "Tokens per hour" : "Tokens per day"}
          </h3>
          {providers.length > 1 && (
            <ul className="flex flex-wrap gap-3.5 text-xs text-muted-foreground">
              {providers.map((each) => (
                <li key={each} className="flex items-center gap-1.5">
                  <span
                    className="size-2 shrink-0 rounded-[2px]"
                    style={{ background: PROVIDER_COLOR[each] }}
                  />
                  {PROVIDER_NAMES[each]}
                  <span className="text-foreground tabular-nums">
                    {formatCount(tokensOf(each))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <ChartContainer config={providerConfig} className="aspect-auto h-44">
          <BarChart
            key={providers.join()}
            data={[...series]}
            margin={{ left: 0, right: 4, top: 4 }}
          >
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="bucket"
              tickLine={false}
              axisLine={false}
              tickFormatter={bucketLabel}
              minTickGap={20}
            />
            <YAxis tickLine={false} axisLine={false} tickFormatter={formatCount} width={40} />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  formatValue={formatCount}
                  formatLabel={bucketLabel}
                  showTotal
                />
              }
            />
            {providers.map((each, index) => (
              <Bar
                key={each}
                stroke="var(--background)"
                strokeWidth={1}
                dataKey={each}
                stackId="tokens"
                fill={`var(--color-${each})`}
                radius={index === providers.length - 1 ? [3, 3, 0, 0] : 0}
              />
            ))}
          </BarChart>
        </ChartContainer>
      </section>

      <Breakdown report={report} total={totalTokens(report.totals)} />
    </>
  )
}

type BreakdownView = "models" | "projects" | "threads"

interface BreakdownRow {
  readonly key: string
  readonly label: string
  readonly detail?: string | undefined
  readonly path?: string | null | undefined
  readonly provider?: AgentProvider | undefined
  readonly amount: UsageAmount
  readonly open?: (() => void) | undefined
}

function Breakdown({ report, total }: { readonly report: UsageReport; readonly total: number }) {
  const [view, setView] = useState<BreakdownView>("threads")
  const [all, setAll] = useState(false)
  const navigate = useNavigate()
  const accounts = useProviderAccounts()
  const projects = useAtomValue(threadProjectsAtom)
  const sessions = useAtomValue(allSessionsAtom)

  const projectNames = useMemo(
    () =>
      new Map(
        AsyncResult.isSuccess(projects)
          ? projects.value.map((project) => [project.id as string, project.name] as const)
          : [],
      ),
    [projects],
  )
  const threads = useMemo(
    () =>
      new Map(
        AsyncResult.isSuccess(sessions)
          ? sessions.value.map((session) => [session.id as string, session] as const)
          : [],
      ),
    [sessions],
  )

  const openThread = useCallback(
    (projectId: string, sessionId: string) => {
      closeSettings()
      void navigate({
        to: "/projects/$projectId/sessions/$sessionId",
        params: { projectId, sessionId },
      })
    },
    [navigate],
  )

  const rows: ReadonlyArray<BreakdownRow> =
    view === "models"
      ? report.byModel.map((row) => ({
          key: `${row.providers.join()}:${row.model ?? ""}`,
          label: usageModelName(
            row.providers.flatMap((each) => accounts[each].flatMap((account) => account.models)),
            row.model,
          ),
          detail: row.providers.map((each) => PROVIDER_NAMES[each]).join(", "),
          provider: row.providers[0],
          amount: row.amount,
        }))
      : view === "projects"
        ? report.byProject.map((row) => ({
            key: row.projectId ?? `folder:${row.folder ?? ""}`,
            label:
              row.projectId === null
                ? folderName(row.folder)
                : (projectNames.get(row.projectId) ?? "A removed project"),
            detail: row.projectId === null ? "CLI" : undefined,
            path: row.folder,
            amount: row.amount,
          }))
        : report.bySession.map(({ sessionId, projectId, cli, amount }) => {
            const project = projectId === null ? undefined : projectNames.get(projectId)
            if (cli !== null) {
              return {
                key: `${cli.provider}:${cli.conversationId}`,
                label: project ?? folderName(cli.folder),
                detail: `CLI, ${formatDay(cli.lastAt)}`,
                path: cli.folder,
                provider: cli.provider,
                amount,
              }
            }
            const thread = sessionId === null ? undefined : threads.get(sessionId)
            return {
              key: sessionId ?? "",
              label: thread?.title ?? "A removed thread",
              detail: project,
              provider: thread?.provider,
              amount,
              open:
                thread === undefined ? undefined : () => openThread(thread.projectId, thread.id),
            }
          })

  const peak = Math.max(0, ...rows.map((row) => totalTokens(row.amount)))
  const withCost = rows.some((row) => row.amount.costUsd !== null)
  const shown = all ? rows : rows.slice(0, TOP_ROWS)

  return (
    <section aria-label="Where they went" className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-2sm font-medium">Where they went</h3>
        <ToggleGroup
          type="single"
          aria-label="Group by"
          value={view}
          onValueChange={(value) => {
            if (value !== "models" && value !== "projects" && value !== "threads") return
            setView(value)
            setAll(false)
          }}
        >
          <ToggleGroupItem value="threads">Threads</ToggleGroupItem>
          <ToggleGroupItem value="projects">Projects</ToggleGroupItem>
          <ToggleGroupItem value="models">Models</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {rows.length === 0 ? (
        <p className="py-2 text-2sm text-muted-foreground">Nothing in this range.</p>
      ) : (
        <ul className="-mx-2.5 flex flex-col">
          {shown.map((row) => (
            <li key={row.key}>
              <BreakdownLine row={row} peak={peak} total={total} withCost={withCost} />
            </li>
          ))}
        </ul>
      )}
      {rows.length > shown.length && (
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5 h-8 self-start rounded-full px-2.5 text-muted-foreground"
          onClick={() => setAll(true)}
        >
          Show {rows.length - shown.length} more
        </Button>
      )}
    </section>
  )
}

function BreakdownLine({
  row,
  peak,
  total,
  withCost,
}: {
  readonly row: BreakdownRow
  readonly peak: number
  readonly total: number
  readonly withCost: boolean
}) {
  const tokens = totalTokens(row.amount)
  const className =
    "flex min-h-9 w-full items-center gap-2.5 px-2.5 text-left text-2sm outline-none smooth-12"
  const share = `${formatShare(tokens, total)} of the tokens, ${plural(row.amount.turns, "turn")}`
  const title = [row.path ?? row.label, share].join("\n")
  const content = (
    <>
      {row.provider !== undefined && (
        <ProviderIcon provider={row.provider} className="size-3.5 shrink-0" />
      )}
      <span className="min-w-0 flex-1 truncate">
        {row.label}
        {row.detail !== undefined && (
          <span className="text-xs text-muted-foreground"> {row.detail}</span>
        )}
      </span>
      <span
        aria-hidden="true"
        className="h-1 w-20 shrink-0 overflow-hidden rounded-full bg-foreground/10 max-sm:hidden"
      >
        <span
          className="block h-full rounded-full bg-foreground/40 transition-[width] duration-200 ease-out"
          style={{
            width: `max(0.25rem, ${shareOf(tokens, peak) * 100}%)`,
            ...(row.provider === undefined ? {} : { background: PROVIDER_COLOR[row.provider] }),
          }}
        />
      </span>
      <span className="w-12 shrink-0 text-right tabular-nums">{formatCount(tokens)}</span>
      {withCost && (
        <span className="w-14 shrink-0 text-right text-muted-foreground tabular-nums">
          {formatCost(row.amount)}
        </span>
      )}
    </>
  )
  return row.open === undefined ? (
    <div className={className} title={title}>
      {content}
    </div>
  ) : (
    <button
      type="button"
      className={cn(
        className,
        "hover:bg-foreground/8 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
      )}
      onClick={row.open}
      title={title}
    >
      {content}
    </button>
  )
}

const STALE_AFTER_MS = 24 * 60 * 60 * 1000

function Limits({
  report,
  live,
  provider,
}: {
  readonly report: UsageReport
  readonly live: ReadonlyArray<AccountUsage>
  readonly provider: AgentProvider | undefined
}) {
  const accounts = useProviderAccounts()
  const [left, setLeft] = useState(false)
  const now = useNow(30000)
  const read = useMemo(() => limitAccounts(report.limits, now), [report.limits, now])
  const readAt = Math.max(0, ...read.map((account) => account.readAt))
  const forecasts = useForecasts(readAt)
  const rows = otherAccountRows(live)
    .filter((a) => a.plan && (!provider || provider === a.provider))
    .map((account) => ({
      key: account.provider + ":" + account.accountId,
      name: account.label,
      provider: account.provider,
      windows: planRows(account.plan, new Date(now)),
      sampled: undefined as number | undefined,
    }))
  for (const account of read) {
    if (provider && provider !== account.provider) continue
    const id = account.accountKey || DEFAULT_ACCOUNT
    const key = account.provider + ":" + id
    if (rows.some((row) => row.key === key)) continue
    const listed = accounts[account.provider]
    const known = listed.find((a) => a.id === id)
    const name = known && listed.length > 1 ? known.name : PROVIDER_NAMES[account.provider]
    rows.push({
      key,
      name,
      provider: account.provider,
      sampled: account.readAt,
      windows: account.windows.map((w) => ({
        label: WINDOW_LABEL[w.window] + " limit",
        utilization: w.used,
        resetsAt: w.resetsAt ? new Date(w.resetsAt).toISOString() : null,
        blocking: true,
      })),
    })
  }
  const unavailable = live.filter(
    (a) => a.provider === "antigravity" && !a.plan && (!provider || provider === a.provider),
  )
  if (!rows.length && !unavailable.length) return null
  const shownForecasts = forecasts.filter((f) =>
    rows.some((r) => r.key === f.provider + ":" + (f.accountKey || DEFAULT_ACCOUNT)),
  )
  return (
    <section aria-label="Plan limits" className="@container min-w-0 basis-full">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-2sm font-medium">Plan limits</h3>
        <ToggleGroup
          type="single"
          aria-label="Limit display"
          value={left ? "left" : "used"}
          onValueChange={(value) => {
            if (value) setLeft(value === "left")
          }}
        >
          <ToggleGroupItem value="used">Used</ToggleGroupItem>
          <ToggleGroupItem value="left">Left</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="space-y-4">
        {rows.map((account) => (
          <div key={account.key}>
            <h4 className="mb-1 flex items-center gap-2 text-2sm font-medium">
              <ProviderIcon provider={account.provider} className="size-4" />
              {account.name}
              {account.sampled !== undefined && (
                <span className="text-xs font-normal text-muted-foreground">
                  Read {formatAgo(account.sampled, now)}
                </span>
              )}
            </h4>
            {account.sampled !== undefined && now - account.sampled > STALE_AFTER_MS ? (
              <p className="text-xs text-muted-foreground">Refresh to see current limits.</p>
            ) : (
              account.windows.map((row, index) => (
                <LimitBar
                  key={row.label + index}
                  row={row}
                  now={now}
                  left={left}
                  provider={account.provider}
                />
              ))
            )}
          </div>
        ))}
        {unavailable.map((a) => (
          <p key={a.accountId} className="text-xs text-muted-foreground">
            Antigravity · {a.name} ·{" "}
            {a.unavailable ?? "No limits reported. Check your CLI version and sign-in."}
          </p>
        ))}
      </div>
      {rows.length > 0 && (
        <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          <span className="h-3 w-0.5 bg-foreground" />
          Even pace
        </p>
      )}
      {shownForecasts.length > 0 && (
        <details className="mt-3 space-y-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer">Forecasts</summary>
          {shownForecasts.map((f) => (
            <div key={[f.provider, f.accountKey, f.window].join(":")}>
              <span className="text-foreground">
                {PROVIDER_NAMES[f.provider]} · {WINDOW_LABEL[f.window]}
              </span>
              <LimitForecast forecast={f} now={now} />
            </div>
          ))}
        </details>
      )}
    </section>
  )
}

function LimitBar({
  row,
  now,
  left,
  provider,
}: {
  readonly row: PlanRow
  readonly now: number
  readonly left: boolean
  readonly provider: AgentProvider
}) {
  const pace = usagePace(row, now)
  const used = Math.round(Math.min(100, Math.max(0, row.utilization)))
  const width = left ? 100 - used : used
  const tick = pace && (left ? 100 - pace.expected : pace.expected)
  const reset = Date.parse(row.resetsAt ?? "")
  const label = row.label.replace(/ limit$/i, "")
  const difference = pace ? (pace.difference > 0 ? "+" : "") + pace.difference + " pp" : ""
  const detail =
    label +
    ", " +
    used +
    "% used" +
    (pace ? ", even pace " + pace.expected + "% (" + difference + ")" : "") +
    (Number.isFinite(reset) ? ", resets " + new Date(reset).toLocaleString() : "")
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 py-0.5 text-xs tabular-nums @min-[500px]:grid-cols-[minmax(0,10rem)_4rem_minmax(3rem,1fr)_4rem]">
      <span className="truncate text-muted-foreground" title={label}>
        {label}
      </span>
      <span className="text-right font-medium whitespace-nowrap">
        {width}% {left ? "left" : "used"}
      </span>
      <Hint
        label={
          <div className="space-y-1 text-xs tabular-nums">
            <p>
              {label} · {used}% used
            </p>
            {pace && (
              <p>
                Even pace {pace.expected}% ({difference})
              </p>
            )}
            {reset > now && <p>Resets {new Date(reset).toLocaleString()}</p>}
          </div>
        }
      >
        <div
          role="img"
          tabIndex={0}
          aria-label={detail}
          className="relative col-span-3 row-start-2 my-2 h-3 rounded-full bg-foreground/10 @min-[500px]:col-span-1 @min-[500px]:row-auto @min-[500px]:my-1.5"
        >
          <div
            className="h-full rounded-full transition-[width] duration-200 ease-out"
            style={{ width: width + "%", backgroundColor: PROVIDER_COLOR[provider] }}
          />
          {tick !== undefined && (
            <span
              className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-background"
              style={{ left: tick + "%" }}
            />
          )}
        </div>
      </Hint>
      <span className="text-right whitespace-nowrap text-muted-foreground">
        {reset > now ? formatSpan(reset - now) : ""}
      </span>
    </div>
  )
}
