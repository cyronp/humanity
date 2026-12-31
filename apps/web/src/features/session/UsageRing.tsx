import { useAtomSet } from "@effect/atom-react"
import {
  type AccountUsage,
  type AgentProvider,
  type ContextUsage,
  PROVIDER_NAMES,
  type SessionId,
  type SessionUsage,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { ChevronDown, RefreshCw, RotateCcw, ScanText } from "lucide-react"
import { memo, useCallback, useEffect, useRef, useState } from "react"
import { Hint } from "@/components/Hint"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { InputGroupButton } from "@/components/ui/input-group"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Progress } from "@/components/ui/progress"
import { ScrollArea } from "@/components/ui/scroll-area"
import { NARROW_HIDDEN } from "@/features/chat/ComposerShelf"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { useProviderAccounts } from "@/features/providers/useProviderModels"
import { describeCause } from "@/lib/errors"
import { useAction } from "@/lib/useAction"
import { contextInspector } from "./contextParts.ts"
import { otherAccountsUsageAtom, refreshUsageAtom, startFreshAtom } from "./atoms.ts"
import {
  accountLabel,
  type CompactWindow,
  compactWindows,
  contextPercentUsed,
  formatTokens,
  formatWhen,
  OTHER_ACCOUNTS_SHOWN,
  otherAccountRows,
  planHeadline,
  type PlanRow,
  planRows,
  type UsageLevel,
  usageLevel,
} from "./usage.ts"

const LEVEL_CLASS: Record<UsageLevel, string> = {
  ok: "text-muted-foreground",
  notice: "text-foreground",
  warning: "text-warning",
  critical: "font-medium text-destructive",
}

const PLAN_SHOWN_FROM = 90

export const UsageRing = memo(function UsageRing({
  sessionId,
  provider,
  accountId,
  usage,
  busy,
  stopped,
}: {
  readonly sessionId: SessionId
  readonly provider: AgentProvider
  readonly accountId: string
  readonly usage: SessionUsage
  readonly busy: boolean
  readonly stopped: boolean
}) {
  const [open, setOpen] = useState(false)
  const { context, plan } = usage
  const rows = planRows(plan, new Date())
  const used = context === null ? 0 : contextPercentUsed(context)
  const left = Math.round(100 - used)
  const level = usageLevel(used)
  const low = level === "warning" || level === "critical"
  const headline = planHeadline(rows)
  const tight =
    !stopped && headline !== undefined && headline.utilization >= PLAN_SHOWN_FROM
      ? headline
      : undefined
  const shown = low
    ? `${left}% left`
    : tight === undefined
      ? undefined
      : `${tight.label} ${Math.round(tight.utilization)}%`
  const tone = low ? LEVEL_CLASS[level] : LEVEL_CLASS[tight === undefined ? "ok" : "warning"]
  const planText =
    headline === undefined
      ? undefined
      : `${headline.label} ${Math.round(headline.utilization)}% used`
  const summary = [context === null ? "context unknown" : `${left}% of the context left`, planText]
    .filter((part) => part !== undefined)
    .join(", ")

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Hint label={summary}>
        <PopoverTrigger asChild>
          <InputGroupButton
            variant="muted"
            size="sm"
            className={cn("shrink-0 px-2 tabular-nums", tone)}
            aria-label={`Context and plan: ${summary}`}
          >
            <Ring percent={used} />
            {shown !== undefined && (
              <span className={cn("text-2sm", !low && NARROW_HIDDEN)}>{shown}</span>
            )}
          </InputGroupButton>
        </PopoverTrigger>
      </Hint>
      <PopoverContent
        side="top"
        align="end"
        collisionPadding={8}
        className="max-h-(--radix-popover-content-available-height) w-84 max-w-[calc(100vw-1rem)] gap-0 overflow-hidden p-0"
      >
        <ScrollArea
          className="min-h-0"
          viewportClassName="p-3 [&>div]:flex! [&>div]:flex-col [&>div]:gap-3"
        >
          {context === null ? (
            <section className="flex flex-col gap-1.5" aria-label="Context">
              <div className="flex items-baseline justify-between gap-2">
                <PopoverHeader>
                  <PopoverTitle>Context</PopoverTitle>
                </PopoverHeader>
                <span className="text-xs text-muted-foreground">Unknown</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {PROVIDER_NAMES[provider]} has not said how much context this thread uses.
              </p>
            </section>
          ) : (
            <ContextSection
              sessionId={sessionId}
              context={context}
              busy={busy}
              onStarted={() => setOpen(false)}
            />
          )}
          <Button
            size="sm"
            variant="outline"
            className="self-start"
            onClick={() => {
              setOpen(false)
              contextInspector.show({ sessionId })
            }}
          >
            <ScanText />
            See what the agent reads
          </Button>
          {plan !== null && (
            <div className="flex flex-col gap-3 border-t pt-3">
              <PlanUsagePanel
                sessionId={sessionId}
                provider={provider}
                accountId={accountId}
                rows={rows}
              />
            </div>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
})

function ContextSection({
  sessionId,
  context,
  busy,
  onStarted,
}: {
  readonly sessionId: SessionId
  readonly context: ContextUsage
  readonly busy: boolean
  readonly onStarted: () => void
}) {
  const used = contextPercentUsed(context)
  const level = usageLevel(used)
  const fresh = useAction(startFreshAtom)
  const start = async () => {
    const exit = await fresh.run({ payload: { sessionId } })
    if (Exit.isSuccess(exit)) onStarted()
  }
  return (
    <section className="flex flex-col gap-2.5" aria-label="Context">
      <div className="flex items-baseline justify-between gap-2">
        <PopoverHeader>
          <PopoverTitle>Context</PopoverTitle>
        </PopoverHeader>
        <span className={cn("text-xs tabular-nums", LEVEL_CLASS[level])}>
          {Math.round(100 - used)}% left
        </span>
      </div>
      <Progress
        value={used}
        aria-label="Context used"
        className="h-1.5"
        indicatorClassName={cn(
          "rounded-full transition-[width] duration-200 ease-out",
          BAR_CLASS[level],
        )}
      />
      <p className="text-xs text-muted-foreground tabular-nums">
        {formatTokens(context.usedTokens)} of {formatTokens(context.maxTokens)} tokens used. When
        full, the agent forgets the oldest part. A fresh session keeps a record of this thread.
      </p>
      <Button
        size="sm"
        variant="outline"
        className="self-start"
        disabled={busy || fresh.pending}
        onClick={() => void start()}
      >
        <RotateCcw />
        Start a fresh session
      </Button>
      {busy && (
        <p className="text-xs text-muted-foreground">Wait until the agent is idle, or stop it.</p>
      )}
      {fresh.error !== undefined && <p className="text-xs text-destructive">{fresh.error}</p>}
    </section>
  )
}

const BAR_CLASS: Record<UsageLevel, string> = {
  ok: "bg-foreground/40",
  notice: "bg-foreground/70",
  warning: "bg-warning",
  critical: "bg-destructive",
}

type Refresh =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Refreshing"; readonly last: Date | undefined }
  | { readonly _tag: "Refreshed"; readonly at: Date }
  | { readonly _tag: "Failed"; readonly error: string }

function useRefreshUsage(sessionId: SessionId) {
  const refreshUsage = useAtomSet(refreshUsageAtom, { mode: "promiseExit" })
  const [state, setState] = useState<Refresh>({ _tag: "Idle" })
  const inFlight = useRef(false)
  const refresh = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    setState((previous) => ({
      _tag: "Refreshing",
      last: previous._tag === "Refreshed" ? previous.at : undefined,
    }))
    const exit = await refreshUsage({ payload: { sessionId } })
    inFlight.current = false
    setState(
      Exit.isSuccess(exit)
        ? { _tag: "Refreshed", at: new Date() }
        : { _tag: "Failed", error: describeCause(exit.cause) },
    )
  }, [refreshUsage, sessionId])
  return [state, refresh] as const
}

type Others =
  | { readonly _tag: "Loading"; readonly accounts: ReadonlyArray<AccountUsage> | undefined }
  | { readonly _tag: "Loaded"; readonly accounts: ReadonlyArray<AccountUsage> }
  | { readonly _tag: "Failed"; readonly error: string }

function useOtherAccounts(sessionId: SessionId) {
  const read = useAtomSet(otherAccountsUsageAtom, { mode: "promiseExit" })
  const [state, setState] = useState<Others>({ _tag: "Loading", accounts: undefined })
  const load = useCallback(
    async (refresh: boolean) => {
      setState((previous) => ({
        _tag: "Loading",
        accounts: previous._tag === "Failed" ? undefined : previous.accounts,
      }))
      const exit = await read({ payload: { sessionId, refresh } })
      setState(
        Exit.isSuccess(exit)
          ? { _tag: "Loaded", accounts: exit.value }
          : { _tag: "Failed", error: describeCause(exit.cause) },
      )
    },
    [read, sessionId],
  )
  return [state, load] as const
}

function RefreshNote({ state }: { readonly state: Refresh }) {
  if (state._tag === "Failed") {
    return (
      <span className={cn("text-xs", LEVEL_CLASS.critical)} title={state.error} aria-live="polite">
        Could not refresh
      </span>
    )
  }
  const at =
    state._tag === "Refreshed" ? state.at : state._tag === "Refreshing" ? state.last : undefined
  return (
    <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
      {at === undefined
        ? ""
        : `Updated ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
    </span>
  )
}

function PlanUsagePanel({
  sessionId,
  provider,
  accountId,
  rows,
}: {
  readonly sessionId: SessionId
  readonly provider: AgentProvider
  readonly accountId: string
  readonly rows: ReadonlyArray<PlanRow>
}) {
  const [refresh, runRefresh] = useRefreshUsage(sessionId)
  const [others, loadOthers] = useOtherAccounts(sessionId)
  const refreshAll = useCallback(
    (again: boolean) => {
      void runRefresh()
      void loadOthers(again)
    },
    [runRefresh, loadOthers],
  )
  useEffect(() => refreshAll(false), [refreshAll])

  const ownAccounts = useProviderAccounts()[provider].filter((account) => account.connected)
  const ownName = ownAccounts.find((account) => account.id === accountId)?.name
  const refreshing = refresh._tag === "Refreshing" || others._tag === "Loading"

  return (
    <>
      <div className="flex items-center gap-2">
        <PopoverHeader className="grow">
          <PopoverTitle>Plan</PopoverTitle>
        </PopoverHeader>
        <RefreshNote state={refresh} />
        <Hint label="Refresh">
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => refreshAll(true)}
            disabled={refreshing}
            aria-label="Refresh plan usage"
          >
            <RefreshCw className={cn(refreshing && "animate-spin")} aria-hidden />
          </Button>
        </Hint>
      </div>
      <section className="flex flex-col gap-2.5" aria-label="This thread's account">
        <div className="flex min-w-0 items-center gap-2 text-2sm">
          <ProviderIcon provider={provider} className="size-3.5" />
          <span className="truncate font-medium">
            {accountLabel(provider, ownName, ownAccounts.length)}
          </span>
          <Badge variant="secondary" className="ml-auto shrink-0">
            This thread
          </Badge>
        </div>
        {rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Every window has reset since the last check.
          </p>
        ) : (
          rows.map((row) => <PlanRowMeter key={row.label} row={row} />)
        )}
      </section>
      <OtherAccounts state={others} />
    </>
  )
}

function PlanRowMeter({ row }: { readonly row: PlanRow }) {
  const level = usageLevel(row.utilization)
  const used = Math.round(row.utilization)
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium">{row.label}</span>
        <span className="tabular-nums">
          <span className={LEVEL_CLASS[level]}>{used}% used</span>
          {row.resetsAt !== null && (
            <span className="text-muted-foreground"> · resets {formatWhen(row.resetsAt)}</span>
          )}
        </span>
      </div>
      <Progress
        value={Math.min(100, Math.max(0, row.utilization))}
        aria-label={row.label}
        className="h-1.5"
        indicatorClassName={cn(
          "rounded-full transition-[width] duration-200 ease-out",
          BAR_CLASS[level],
        )}
      />
    </div>
  )
}

type OtherAccountRowData = ReturnType<typeof otherAccountRows>[number]

function OtherAccounts({ state }: { readonly state: Others }) {
  const [expanded, setExpanded] = useState(false)
  if (state._tag === "Failed") {
    return (
      <p className="border-t pt-2.5 text-xs text-muted-foreground" title={state.error}>
        Could not read your other accounts.
      </p>
    )
  }
  if (state.accounts === undefined) {
    return (
      <p className="border-t pt-2.5 text-xs text-muted-foreground">Checking your other accounts…</p>
    )
  }
  const accounts = otherAccountRows(state.accounts)
  if (accounts.length === 0) return null
  const hidden = accounts.length - OTHER_ACCOUNTS_SHOWN
  const list = (shown: ReadonlyArray<OtherAccountRowData>) =>
    shown.map((account) => (
      <OtherAccountRow key={`${account.provider}/${account.accountId}`} account={account} />
    ))
  return (
    <section className="flex flex-col border-t pt-2.5" aria-label="Other accounts">
      <span className="pb-1 text-xs font-medium text-muted-foreground">Other accounts</span>
      {expanded ? (
        <ScrollArea viewportClassName="max-h-44 overscroll-contain">{list(accounts)}</ScrollArea>
      ) : (
        list(accounts.slice(0, OTHER_ACCOUNTS_SHOWN))
      )}
      {!expanded && hidden > 0 && (
        <Button
          variant="ghost"
          size="xs"
          className="mt-1 text-muted-foreground"
          onClick={() => setExpanded(true)}
        >
          Show {hidden} more
          <ChevronDown data-icon="inline-end" aria-hidden />
        </Button>
      )}
    </section>
  )
}

function OtherAccountRow({ account }: { readonly account: OtherAccountRowData }) {
  const { plan } = account
  const windows = plan === null ? [] : compactWindows(plan, new Date())
  return (
    <div className="flex min-w-0 items-center gap-2 border-b py-2 text-xs last:border-b-0">
      <ProviderIcon provider={account.provider} className="size-3.5" />
      <span className="grow truncate font-medium">{account.label}</span>
      {plan === null ? (
        <span className="shrink-0 text-muted-foreground" title={account.unavailable ?? undefined}>
          {account.unavailable === null ? "Limits not available" : "Could not read its limits"}
        </span>
      ) : windows.length === 0 ? (
        <span className="shrink-0 text-muted-foreground">No limits to show</span>
      ) : (
        windows.map((window) => <MiniMeter key={window.label} window={window} />)
      )}
    </div>
  )
}

function MiniMeter({ window }: { readonly window: CompactWindow }) {
  const level = usageLevel(window.used)
  const percent = Math.round(window.used)
  const resets =
    window.resetsAt !== null && window.used > 0 ? `, resets ${formatWhen(window.resetsAt)}` : ""
  const description = `${window.label}: ${percent}% used${resets}`
  return (
    <span
      className={cn("flex shrink-0 items-center gap-1.5 tabular-nums", LEVEL_CLASS[level])}
      role="img"
      aria-label={description}
      title={description}
    >
      <span className="max-w-12 truncate text-muted-foreground" aria-hidden>
        {window.short}
      </span>
      <span className="flex h-1 w-8 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span
          className={cn("rounded-full transition-[width] duration-200 ease-out", BAR_CLASS[level])}
          style={{ width: `${Math.min(100, Math.max(0, window.used))}%` }}
        />
      </span>
      <span className="w-8 text-right" aria-hidden>
        {percent}%
      </span>
    </span>
  )
}

const RADIUS = 6
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

function Ring({ percent }: { readonly percent: number }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4 -rotate-90" aria-hidden>
      <circle
        cx="8"
        cy="8"
        r={RADIUS}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        opacity="0.25"
      />
      <circle
        cx="8"
        cy="8"
        r={RADIUS}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={CIRCUMFERENCE * (1 - percent / 100)}
        className="transition-[stroke-dashoffset] duration-500"
      />
    </svg>
  )
}
