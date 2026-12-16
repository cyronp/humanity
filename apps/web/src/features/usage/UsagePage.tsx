import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type AgentProvider,
  DEFAULT_ACCOUNT,
  PROVIDER_NAMES,
  totalTokens,
  type UsageAmount,
  type UsageReport,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { RefreshCw } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { projectsAtom } from "@/features/projects/atoms"
import { modelDisplayName } from "@/features/providers/models"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { useProviderAccounts } from "@/features/providers/useProviderModels"
import { allSessionsAtom, usageReportAtom } from "@/features/session/atoms"
import { type UsageLevel, usageLevel } from "@/features/session/usage"
import { describeCause } from "@/lib/errors"
import { IconButton } from "@/components/IconButton"
import {
  aheadOfPace,
  chartProviders,
  closeUsage,
  firstLimitTab,
  formatAgo,
  formatCost,
  formatCount,
  formatShare,
  formatSpan,
  type LimitAccount,
  limitAccounts,
  type LimitWindow,
  limitTabs,
  pageOf,
  providersIn,
  rangeOf,
  shareOf,
  storedRange,
  storeRange,
  tokenSeries,
  USAGE_RANGES,
  type UsageRange,
  type UsageRangeId,
  WINDOW_LABEL,
} from "./usage.ts"

const PROVIDER_COLOR: Record<AgentProvider, string> = {
  "claude-code": "#D97757",
  codex: "var(--foreground)",
  kiro: "#9046FF",
  antigravity: "#3186FF",
}

const providerConfig: ChartConfig = Object.fromEntries(
  (Object.keys(PROVIDER_COLOR) as Array<AgentProvider>).map((provider) => [
    provider,
    { label: PROVIDER_NAMES[provider], color: PROVIDER_COLOR[provider] },
  ]),
)

const LIMIT_FILL: Record<UsageLevel, string> = {
  ok: "bg-foreground/45",
  notice: "bg-yellow-500",
  warning: "bg-orange-500",
  critical: "bg-red-500",
}

const AHEAD = "text-orange-600 dark:text-orange-400"

const BREAKDOWN_PAGE = 6

const NO_AMOUNT: UsageAmount = {
  turns: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  costUsd: null,
}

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

export default function UsagePage() {
  const load = useAtomSet(usageReportAtom, { mode: "promiseExit" })
  const [rangeId, setRangeId] = useState<UsageRangeId>(storedRange)
  const [provider, setProvider] = useState<AgentProvider>()
  const [reloads, setReloads] = useState(0)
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
  }, [load, rangeId, provider, request])

  const pick = (value: string) => {
    const next = USAGE_RANGES.find((each) => each.id === value)?.id
    if (next === undefined) return
    setRangeId(next)
    storeRange(next)
  }

  const loading = loaded?.request !== request

  return (
    <div className="flex min-h-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ToggleGroup type="single" value={rangeId} onValueChange={pick}>
          {USAGE_RANGES.map((each) => (
            <ToggleGroupItem key={each.id} value={each.id}>
              {each.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <IconButton
          variant="ghost"
          size="icon-sm"
          label="Refresh usage"
          disabled={loading}
          onClick={() => setReloads((count) => count + 1)}
        >
          <RefreshCw className={cn(loading && "animate-spin")} />
        </IconButton>
      </div>
      {loaded === undefined ? (
        <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
          <Spinner /> Adding up the turns…
        </div>
      ) : "error" in loaded ? (
        <p className="text-sm text-destructive">{loaded.error}</p>
      ) : (
        <div
          aria-busy={loading}
          className={cn(
            "flex flex-wrap items-start gap-6 transition-opacity",
            loading && "opacity-50 delay-150",
          )}
        >
          <aside className="flex min-w-0 flex-[1_1_13rem] flex-col gap-5 sm:max-w-64">
            <Summary report={loaded.report} />
            <ProviderFilter report={loaded.report} selected={provider} onSelect={setProvider} />
            <Limits
              key={provider ?? ""}
              report={loaded.report}
              now={loaded.at}
              preferred={provider}
            />
          </aside>
          <div className="flex min-w-0 flex-[999_1_28rem] flex-col gap-6">
            <Report report={loaded.report} range={loaded.range} provider={loaded.provider} />
          </div>
        </div>
      )}
    </div>
  )
}

function Summary({ report }: { readonly report: UsageReport }) {
  const cost = formatCost(report.totals)
  const others = report.byDay.some((entry) => entry.provider !== "claude-code")
  const threads = report.threads
  return (
    <div className="flex flex-col gap-0.5">
      <span className="flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold tracking-tight tabular-nums">
          {formatCount(totalTokens(report.totals))}
        </span>
        <span className="text-base font-medium text-muted-foreground">tokens</span>
      </span>
      <span className="text-sm text-muted-foreground">
        {threads.toLocaleString()} {threads === 1 ? "thread" : "threads"}
        {cost !== undefined && (
          <>
            {" · "}
            <span className="font-medium text-foreground tabular-nums">{cost}</span>
            {others && " from Claude Code"}
          </>
        )}
      </span>
    </div>
  )
}

function ProviderFilter({
  report,
  selected,
  onSelect,
}: {
  readonly report: UsageReport
  readonly selected: AgentProvider | undefined
  readonly onSelect: (provider: AgentProvider | undefined) => void
}) {
  const listed = report.byProvider.filter((row) => row.amount.turns > 0)
  const rows =
    selected === undefined || listed.some((row) => row.provider === selected)
      ? listed
      : [...listed, { provider: selected, amount: { ...NO_AMOUNT } }]
  const total = rows.reduce((sum, row) => sum + totalTokens(row.amount), 0)
  const rowClass =
    "flex w-full flex-col gap-1.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted/60 aria-pressed:bg-muted aria-pressed:font-medium"
  return (
    <nav aria-label="Providers" className="flex flex-col gap-0.5">
      <button
        type="button"
        aria-pressed={selected === undefined}
        className={rowClass}
        onClick={() => onSelect(undefined)}
      >
        <span className="flex w-full items-center gap-2">
          <span className="min-w-0 flex-1 truncate">All providers</span>
          <span className="font-normal text-muted-foreground tabular-nums">
            {formatCount(total)}
          </span>
        </span>
      </button>
      {rows.map((row) => {
        const tokens = totalTokens(row.amount)
        return (
          <button
            key={row.provider}
            type="button"
            aria-pressed={selected === row.provider}
            className={rowClass}
            title={`${formatShare(tokens, total)} of the tokens`}
            onClick={() => onSelect(row.provider)}
          >
            <span className="flex w-full items-center gap-2">
              <ProviderIcon provider={row.provider} className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{PROVIDER_NAMES[row.provider]}</span>
              <span className="font-normal text-muted-foreground tabular-nums">
                {formatCount(tokens)}
              </span>
            </span>
            <span className="block h-[3px] overflow-hidden rounded-full bg-border">
              <span
                className="block h-full rounded-full"
                style={{
                  width: `${shareOf(tokens, total) * 100}%`,
                  background: PROVIDER_COLOR[row.provider],
                }}
              />
            </span>
          </button>
        )
      })}
    </nav>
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

  if (report.totals.turns === 0) {
    return (
      <div className="flex flex-col items-center gap-1 py-10 text-center text-sm text-muted-foreground">
        <p>
          {provider === undefined || providersIn(report).length === 0
            ? "No turns in this range yet."
            : `No turns on ${PROVIDER_NAMES[provider]} in this range.`}
        </p>
        <p className="text-xs">
          Each turn that finishes in Humanity counts here, with the tokens its agent reports.
        </p>
      </div>
    )
  }

  return (
    <>
      <section className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-medium">
            {range.hourly ? "Tokens per hour" : "Tokens per day"}
          </h3>
          <ul className="flex flex-wrap gap-3.5 text-xs">
            {providers.map((each) => (
              <li key={each} className="flex items-center gap-1.5">
                <span
                  className="size-2 shrink-0 rounded-[2px]"
                  style={{ background: PROVIDER_COLOR[each] }}
                />
                {PROVIDER_NAMES[each]}
              </li>
            ))}
          </ul>
        </div>
        <ChartContainer config={providerConfig} className="aspect-auto h-52">
          <BarChart data={[...series]} margin={{ left: 0, right: 4, top: 4 }}>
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
  readonly provider?: AgentProvider | undefined
  readonly amount: UsageAmount
  readonly open?: (() => void) | undefined
}

function Breakdown({ report, total }: { readonly report: UsageReport; readonly total: number }) {
  const [view, setView] = useState<BreakdownView>("threads")
  const [page, setPage] = useState(0)
  const navigate = useNavigate()
  const accounts = useProviderAccounts()
  const projects = useAtomValue(projectsAtom)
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
      closeUsage()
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
          key: `${row.provider}:${row.model ?? ""}`,
          label: modelDisplayName(
            accounts[row.provider].flatMap((account) => account.models),
            row.model,
          ),
          detail: PROVIDER_NAMES[row.provider],
          provider: row.provider,
          amount: row.amount,
        }))
      : view === "projects"
        ? report.byProject.map((row) => ({
            key: row.projectId,
            label: projectNames.get(row.projectId) ?? "A removed project",
            amount: row.amount,
          }))
        : report.bySession.map((row) => {
            const thread = threads.get(row.sessionId)
            return {
              key: row.sessionId,
              label: thread?.title ?? "A removed thread",
              detail: projectNames.get(row.projectId),
              provider: thread?.provider,
              amount: row.amount,
              open:
                thread === undefined ? undefined : () => openThread(row.projectId, row.sessionId),
            }
          })

  const peak = Math.max(0, ...rows.map((row) => totalTokens(row.amount)))
  const withCost = rows.some((row) => row.amount.costUsd !== null)
  const shown = pageOf(rows, page, BREAKDOWN_PAGE)

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Top {view}</h3>
        <ToggleGroup
          type="single"
          value={view}
          onValueChange={(value) => {
            if (value !== "models" && value !== "projects" && value !== "threads") return
            setView(value)
            setPage(0)
          }}
        >
          <ToggleGroupItem value="models" size="sm">
            Models
          </ToggleGroupItem>
          <ToggleGroupItem value="projects" size="sm">
            Projects
          </ToggleGroupItem>
          <ToggleGroupItem value="threads" size="sm">
            Threads
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="flex flex-col text-sm">
        <div
          className={cn(
            "grid items-center gap-3 border-b pb-1.5 text-xs text-muted-foreground",
            withCost
              ? "grid-cols-[minmax(0,1fr)_3.5rem_4rem_3rem_4rem]"
              : "grid-cols-[minmax(0,1fr)_3.5rem_4rem_3rem]",
          )}
        >
          <span>Name</span>
          <span className="text-right">Turns</span>
          <span className="text-right">Tokens</span>
          <span className="text-right">Share</span>
          {withCost && <span className="text-right">Cost</span>}
        </div>
        <div className="flex min-h-72 flex-col">
          {rows.length === 0 ? (
            <p className="py-4 text-xs text-muted-foreground">Nothing in this range.</p>
          ) : (
            shown.rows.map((row) => (
              <BreakdownLine
                key={row.key}
                row={row}
                peak={peak}
                total={total}
                withCost={withCost}
              />
            ))
          )}
        </div>
        <div className="flex h-12 items-center justify-between gap-3 border-t pt-2">
          <span className="text-sm text-muted-foreground tabular-nums">
            {rows.length === 0
              ? "No rows"
              : `Showing ${shown.first}–${shown.last} of ${rows.length}`}
          </span>
          <Pagination className="mx-0 w-auto">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious
                  disabled={shown.page === 0}
                  onClick={() => setPage(shown.page - 1)}
                />
              </PaginationItem>
              {Array.from({ length: shown.pageCount }, (_, index) => (
                <PaginationItem key={index}>
                  <PaginationLink
                    isActive={index === shown.page}
                    aria-label={`Page ${index + 1}`}
                    onClick={() => setPage(index)}
                  >
                    {index + 1}
                  </PaginationLink>
                </PaginationItem>
              ))}
              <PaginationItem>
                <PaginationNext
                  disabled={shown.page >= shown.pageCount - 1}
                  onClick={() => setPage(shown.page + 1)}
                />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        </div>
      </div>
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
  const className = cn(
    "grid h-12 w-full shrink-0 items-center gap-3 border-b text-left last:border-b-0",
    withCost
      ? "grid-cols-[minmax(0,1fr)_3.5rem_4rem_3rem_4rem]"
      : "grid-cols-[minmax(0,1fr)_3.5rem_4rem_3rem]",
    row.open !== undefined && "cursor-pointer rounded-sm hover:bg-muted/50",
  )
  const content = (
    <>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-1.5">
          {row.provider !== undefined && (
            <ProviderIcon provider={row.provider} className="size-3.5 shrink-0" />
          )}
          <span className="truncate" title={row.label}>
            {row.label}
          </span>
          {row.detail !== undefined && (
            <span className="shrink-0 truncate text-xs text-muted-foreground">{row.detail}</span>
          )}
        </span>
        <span className="h-1 overflow-hidden rounded-full bg-muted">
          <span
            className="block h-full rounded-full bg-foreground/40"
            style={{
              width: `max(0.25rem, ${shareOf(tokens, peak) * 100}%)`,
              ...(row.provider === undefined ? {} : { background: PROVIDER_COLOR[row.provider] }),
            }}
          />
        </span>
      </span>
      <span className="text-right text-muted-foreground tabular-nums">{row.amount.turns}</span>
      <span className="text-right font-medium tabular-nums">{formatCount(tokens)}</span>
      <span className="text-right text-muted-foreground tabular-nums">
        {formatShare(tokens, total)}
      </span>
      {withCost && (
        <span className="text-right text-muted-foreground tabular-nums">
          {formatCost(row.amount) ?? "—"}
        </span>
      )}
    </>
  )
  return row.open === undefined ? (
    <div className={className}>{content}</div>
  ) : (
    <button type="button" className={className} onClick={row.open} title="Open the thread">
      {content}
    </button>
  )
}

const STALE_AFTER_MS = 24 * 60 * 60 * 1000

function Limits({
  report,
  now,
  preferred,
}: {
  readonly report: UsageReport
  readonly now: number
  readonly preferred: AgentProvider | undefined
}) {
  const accounts = useProviderAccounts()
  const tabs = useMemo(() => limitTabs(limitAccounts(report.limits, now)), [report.limits, now])
  const [picked, setPicked] = useState<string>()
  if (tabs.length === 0) return null
  const current = picked ?? firstLimitTab(tabs, preferred) ?? tabs[0]?.provider
  const readAt = Math.max(...tabs.flatMap((tab) => tab.accounts.map((account) => account.readAt)))
  const stale = now - readAt > STALE_AFTER_MS
  const nameOf = (row: LimitAccount): string => {
    const listed = accounts[row.provider]
    const id = row.accountKey === "" ? DEFAULT_ACCOUNT : row.accountKey
    const account = listed.find((each) => each.id === id)
    if (account === undefined && row.accountKey !== "") return "A removed account"
    return account === undefined || listed.length < 2 ? PROVIDER_NAMES[row.provider] : account.name
  }

  return (
    <section aria-label="Plan limits" className="flex flex-col gap-3.5 border-t pt-4">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-medium">Plan limits</h3>
        <span className="text-xs text-muted-foreground">
          {stale
            ? `Last read ${formatAgo(readAt, now)}, too old to show.`
            : `Read ${formatAgo(readAt, now)}`}
        </span>
      </div>
      {!stale && (
        <Tabs value={current} onValueChange={setPicked} className="gap-3.5">
          {tabs.length > 1 && (
            <TabsList className="w-full" aria-label="Plan limits by provider">
              {tabs.map((tab) => (
                <TabsTrigger key={tab.provider} value={tab.provider} className="min-w-0 text-xs">
                  <span className="truncate">{PROVIDER_NAMES[tab.provider]}</span>
                  <span className={cn("tabular-nums", tab.ahead ? AHEAD : "text-muted-foreground")}>
                    {Math.round(tab.highest)}%
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          )}
          {tabs.map((tab) => (
            <TabsContent key={tab.provider} value={tab.provider} className="flex flex-col gap-4">
              {tab.accounts.map((account) => (
                <div key={account.key} className="flex flex-col gap-2">
                  <div className="flex min-w-0 items-center gap-2 text-sm">
                    <ProviderIcon provider={account.provider} className="size-3.5 shrink-0" />
                    <span className="min-w-0 truncate font-medium">{nameOf(account)}</span>
                  </div>
                  {account.windows.map((window) => (
                    <LimitBar key={window.window} window={window} now={now} />
                  ))}
                </div>
              ))}
            </TabsContent>
          ))}
        </Tabs>
      )}
    </section>
  )
}

function LimitBar({ window, now }: { readonly window: LimitWindow; readonly now: number }) {
  const used = Math.round(window.used)
  const ahead = aheadOfPace(window)
  const resets = window.resetSince
    ? "has reset"
    : window.resetsAt === undefined
      ? ""
      : `resets in ${formatSpan(window.resetsAt - now)}`
  const label = `${WINDOW_LABEL[window.window]} limit: ${used}% used${
    window.elapsed === undefined ? "" : `, ${Math.round(window.elapsed * 100)}% of the window gone`
  }${ahead ? ", ahead of pace" : ""}${resets === "" ? "" : `, ${resets}`}`
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <div className="flex items-baseline gap-1.5 whitespace-nowrap">
        <span className="flex-1 text-muted-foreground">{WINDOW_LABEL[window.window]}</span>
        <span className={cn("font-medium tabular-nums", ahead && AHEAD)}>{used}%</span>
        {resets !== "" && <span className="truncate text-muted-foreground">· {resets}</span>}
      </div>
      <div
        role="img"
        aria-label={label}
        title={
          window.resetsAt === undefined
            ? label
            : `${label}\nResets ${new Date(window.resetsAt).toLocaleString(undefined, {
                weekday: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}`
        }
        className="relative h-1.5 rounded-full bg-muted"
      >
        <div
          className={cn("h-full rounded-full", LIMIT_FILL[usageLevel(window.used)])}
          style={{ width: `${window.used}%` }}
        />
        {window.elapsed !== undefined && (
          <div
            className="absolute -top-[3px] -bottom-[3px] w-0.5 rounded-full bg-foreground/70"
            style={{ left: `calc(${window.elapsed * 100}% - 1px)` }}
          />
        )}
      </div>
    </div>
  )
}
