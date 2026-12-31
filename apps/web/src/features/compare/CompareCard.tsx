import { useAtomSet } from "@effect/atom-react"
import {
  type ArenaApplyResult,
  type ArenaCandidateEvaluation,
  type ArenaInfo,
  type CompareRun,
  type GroupComparison,
  plural,
  type Project,
  type Session,
  totalTokens,
  type WorkingTreeDiff,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import {
  AlertTriangle,
  ChevronRight,
  CircleCheck,
  Columns3,
  GitBranch,
  GitMerge,
  MessageCircleQuestion,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react"
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react"
import { Hint, Hinted } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { ChangeCount, FileDiffView } from "@/features/diff/FileDiffView"
import { modelDisplayName } from "@/features/providers/models"
import { ProviderIcon, PROVIDERS } from "@/features/providers/ProviderIcon"
import { useProviderModels } from "@/features/providers/useProviderModels"
import {
  compareGroupAtom,
  endSessionAtom,
  keepArenaRunAtom,
  renameSessionAtom,
  verifyArenaAtom,
} from "@/features/session/atoms"
import { ThreadStatus } from "@/features/session/ThreadStatus"
import { openSettings } from "@/features/settings/settings"
import { formatCost, formatCount, formatSpan } from "@/features/usage/usage"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import {
  baselineSummary,
  collectCombinableFiles,
  evaluationHeadline,
  suiteStatusLabel,
  suiteTone,
  tonePillClass,
} from "./arena.ts"
import { ArenaApplyPanel } from "./ArenaApplyPanel.tsx"
import { ArenaCombinePanel } from "./ArenaCombinePanel.tsx"
import { ArenaEvidenceDrawer } from "./ArenaEvidenceDrawer.tsx"
import { useTool } from "@/features/workflow/useWorkflow"
import { arenaPreviewDialog } from "./ArenaPreviewDialog.tsx"
import { ArenaReviewPanel, ArenaReviews } from "./ArenaReviewPanel.tsx"
import {
  compareCardId,
  flippedTo,
  flipTo,
  runChanges,
  storeComparison,
  useComparison,
  useCompareView,
} from "./compare.ts"
import { runsTitle } from "./runs.ts"
import { useGroupRuns } from "./useRuns.ts"
import { Expand } from "@/components/motion/Expand"
import { glideIntoView } from "@/lib/motion"

const REFRESH_MS = 4000

const isWorking = (run: Session): boolean =>
  run.status === "running" || run.status === "waiting_for_human"

const useRunName = (): ((run: Session) => string) => {
  const { models } = useProviderModels()
  return (run) => {
    if (run.title.endsWith(" · Combined")) return "Combined"
    const name = modelDisplayName(models[run.provider], run.model)
    return name === "Default" ? PROVIDERS[run.provider].name : name
  }
}

/** Keeps the card where it was on the screen when you go from one run to another. */
const useHeldPlace = (sessionId: string) => {
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    const flip = flippedTo(sessionId)
    if (flip === undefined) return
    const frame = requestAnimationFrame(() => {
      const viewport = card.current?.closest("[data-slot=message-scroller-viewport]")
      const top = card.current?.getBoundingClientRect().top
      if (top !== undefined) viewport?.scrollBy({ top: top - flip.top, behavior: "instant" })
      flipTo(undefined)
    })
    return () => cancelAnimationFrame(frame)
  }, [sessionId])
  return card
}

type ActivePanel = "none" | "keep" | "apply" | "combine" | "cleanup" | "review"

interface InspectedEvidence {
  readonly sessionId: string
  readonly suiteName?: string | undefined
}

/** The runs of one prompt, under that prompt. Compare verified results and choose what to keep or apply. */
export function CompareCard({
  session,
  groupId,
  project,
}: {
  readonly session: Session
  readonly groupId: string
  readonly project: Project
}) {
  const offersMore = useTool("arena")
  const runs = useGroupRuns(groupId)
  const comparison = useComparison(groupId)
  const load = useAtomSet(compareGroupAtom, { mode: "promiseExit" })
  const verify = useAtomSet(verifyArenaAtom, { mode: "promiseExit" })
  const [error, setError] = useState<string>()
  const [verifying, setVerifying] = useState(false)
  const [panel, setPanel] = useState<ActivePanel>("none")
  const [inspected, setInspected] = useState<InspectedEvidence>()
  const [appliedBanner, setAppliedBanner] = useState<ArenaApplyResult>()
  const { view, change } = useCompareView(groupId)
  const navigate = useNavigate()
  const nameOf = useRunName()
  const card = useHeldPlace(session.id)
  const listId = useId()

  const arena = comparison?.arena ?? null
  const evaluating =
    arena?.baseline.state === "running" ||
    comparison?.runs.some((run) => run.evaluation?.state === "running") === true
  const working = runs.some(isWorking) || evaluating
  const statuses = runs.map((run) => run.status).join()

  const refreshComparison = async () => {
    const exit = await load({ payload: { groupId } })
    setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined)
    if (Exit.isSuccess(exit)) storeComparison(exit.value)
  }

  useEffect(() => {
    let current = true
    const refresh = () =>
      void load({ payload: { groupId } }).then((exit) => {
        if (!current) return
        setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined)
        if (Exit.isSuccess(exit)) storeComparison(exit.value)
      })
    refresh()
    const refreshShown = () => {
      if (!document.hidden) refresh()
    }
    const timer = working ? setInterval(refreshShown, REFRESH_MS) : undefined
    if (working) document.addEventListener("visibilitychange", refreshShown)
    return () => {
      current = false
      clearInterval(timer)
      document.removeEventListener("visibilitychange", refreshShown)
    }
  }, [groupId, load, statuses, working])

  const combinable = useMemo(
    () => collectCombinableFiles(comparison?.runs ?? []),
    [comparison?.runs],
  )
  const canCombine = useMemo(() => {
    const activeWithDiff = (comparison?.runs ?? []).filter(
      (run) => run.session.status !== "ended" && (run.diff?.files.length ?? 0) > 0,
    )
    return activeWithDiff.length >= 2 && combinable.length > 0
  }, [comparison?.runs, combinable.length])

  if (runs.length < 2) return null
  const open = runs.filter((run) => run.status !== "ended")
  const decided = open.length < 2
  const figures = new Map(comparison?.runs.map((run) => [run.session.id as string, run]))
  const suites = arena?.suites ?? []
  const baselineBadge = baselineSummary(arena?.baseline, suites.length)

  const pick = (run: Session) => {
    if (run.id === session.id) return
    const top = card.current?.getBoundingClientRect().top
    if (top !== undefined) flipTo({ to: run.id, top })
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: run.projectId, sessionId: run.id },
      replace: true,
    })
  }

  const runVerification = async () => {
    setVerifying(true)
    setError(undefined)
    const exit = await verify({ payload: { groupId } })
    setVerifying(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    storeComparison(exit.value)
  }

  const openFileDiff = (run: Session, filePath?: string) => {
    if (filePath !== undefined) change({ file: filePath })
    if (run.id !== session.id) pick(run)
    requestAnimationFrame(() => {
      const files = document.getElementById(`arena-files-${groupId}`)
      if (files !== null) glideIntoView(files, "nearest")
    })
  }

  if (decided && view.unfolded !== true) {
    const [kept] = open
    return (
      <section
        id={compareCardId(session.id)}
        ref={card}
        aria-label="Compared runs"
        className="flex"
      >
        <Button
          variant="muted"
          size="sm"
          className="-ml-2.75 min-w-0 font-normal"
          aria-expanded={false}
          onClick={() => change({ unfolded: true })}
        >
          <CircleCheck />
          <span className="truncate">
            {kept === undefined
              ? `${plural(runs.length, "run")}, all ended`
              : `Kept ${nameOf(kept)} out of ${plural(runs.length, "run")}`}
          </span>
          <ChevronRight />
        </Button>
      </section>
    )
  }

  const inspectedRun =
    inspected === undefined ? undefined : runs.find((run) => run.id === inspected.sessionId)
  const inspectedEval =
    inspected === undefined
      ? undefined
      : (figures.get(inspected.sessionId)?.evaluation ?? undefined)
  const inspectedSuite =
    inspected?.suiteName === undefined
      ? undefined
      : inspectedEval?.suites.find((item) => item.suite === inspected.suiteName)

  const currentFigure = figures.get(session.id)
  const currentHasChanges = (currentFigure?.diff?.files.length ?? 0) > 0

  return (
    <section
      id={compareCardId(session.id)}
      ref={card}
      aria-label="Compared runs"
      className="tray flex flex-col border p-1 smooth-20"
    >
      <div className="flex min-h-9 flex-wrap items-center gap-2 pr-1 pl-3.75">
        <h2 id={listId} className="min-w-0 truncate text-2sm font-medium">
          Arena · {plural(runs.length, "model")}
        </h2>
        {comparison?.base != null && (
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
            <GitBranch className="size-3" />
            <span>
              {arena?.baseBranch ? `${arena.baseBranch} @ ` : ""}
              {comparison.base.slice(0, 7)}
            </span>
          </span>
        )}
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-medium",
            tonePillClass(baselineBadge.tone),
          )}
          title={arena?.baseline.error ?? undefined}
        >
          {baselineBadge.label}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {offersMore && (
            <>
              <Button
                variant="muted"
                size="xs"
                className="h-7 rounded-full"
                onClick={() =>
                  arenaPreviewDialog.show({
                    groupId,
                    runs: runs
                      .filter((run) => run.status !== "ended")
                      .map((run) => ({ session: run, name: nameOf(run) })),
                  })
                }
              >
                <Columns3 className="size-3" />
                Previews
              </Button>
              <Hinted hint={working ? "When every run is done" : null}>
                <Hint label="Ask another agent to compare the runs">
                  <Button
                    variant="muted"
                    size="xs"
                    className="h-7 rounded-full"
                    aria-expanded={panel === "review"}
                    disabled={working}
                    onClick={() => setPanel(panel === "review" ? "none" : "review")}
                  >
                    <MessageCircleQuestion className="size-3" />
                    Opinion
                  </Button>
                </Hint>
              </Hinted>
            </>
          )}
          {suites.length > 0 ? (
            <Button
              variant="muted"
              size="xs"
              className="h-7 rounded-full"
              disabled={verifying || evaluating}
              onClick={() => void runVerification()}
            >
              {verifying || evaluating ? <Spinner /> : <RefreshCw className="size-3" />}
              <span>{evaluating ? "Verifying" : "Verify"}</span>
            </Button>
          ) : (
            <Button
              variant="muted"
              size="xs"
              className="h-7 rounded-full"
              onClick={() => openSettings("projects", project.id)}
            >
              Set up checks
            </Button>
          )}
          {decided && (
            <Button
              variant="muted"
              size="sm"
              className="h-7 rounded-full"
              aria-expanded
              onClick={() => change({ unfolded: false })}
            >
              Hide
            </Button>
          )}
        </div>
      </div>

      {arena !== null && arena.differences.length > 0 && (
        <div className="mx-1 mb-1 flex items-start gap-2 rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-xs text-warning">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <div className="space-y-0.5">
            {arena.differences.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
        </div>
      )}

      {appliedBanner !== undefined && (
        <div className="mx-1 mb-1 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/30 bg-success/10 px-3 py-2 text-xs text-success">
          <span>
            Applied {plural(appliedBanner.appliedFiles.length, "file")} to{" "}
            <span className="font-mono">{appliedBanner.targetBranch ?? "checkout"}</span>.
            {appliedBanner.recoveryRef !== null && (
              <>
                {" "}
                Recovery ref: <code className="font-mono">{appliedBanner.recoveryRef}</code>
              </>
            )}
          </span>
          <Button
            variant="ghost"
            size="xs"
            className="h-6 text-xs"
            onClick={() => setAppliedBanner(undefined)}
          >
            Dismiss
          </Button>
        </div>
      )}

      {arena?.decision != null && appliedBanner === undefined && (
        <DecisionBanner decision={arena.decision} runs={runs} nameOf={nameOf} />
      )}

      <div className="well overflow-x-auto p-1 smooth-16">
        <table aria-labelledby={listId} className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-border/50 text-[11px] font-medium text-muted-foreground">
              <th className="py-1.5 pr-2 pl-2.5 font-medium">Model</th>
              {suites.length > 0 ? (
                suites.map((suite) => (
                  <th key={suite.name} className="px-2 py-1.5 font-mono font-medium">
                    {suite.name}
                  </th>
                ))
              ) : (
                <th className="px-2 py-1.5 font-medium">Verification</th>
              )}
              <th className="px-2 py-1.5 text-right font-medium">Changes</th>
              <th className="px-2 py-1.5 text-right font-medium">Time</th>
              <th className="py-1.5 pr-2.5 pl-2 text-right font-medium">Usage</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <ArenaRow
                key={run.id}
                run={run}
                name={nameOf(run)}
                figures={figures.get(run.id)}
                suites={suites}
                picked={run.id === session.id}
                onPick={() => pick(run)}
                onInspect={(suiteName) =>
                  setInspected((prev) =>
                    prev?.sessionId === run.id && prev.suiteName === suiteName
                      ? undefined
                      : { sessionId: run.id, suiteName },
                  )
                }
                onOpenDiff={() => openFileDiff(run)}
              />
            ))}
          </tbody>
        </table>
      </div>

      <Expand
        open={inspected !== undefined && inspectedRun !== undefined && inspectedEval !== undefined}
      >
        {inspected !== undefined && inspectedRun !== undefined && inspectedEval !== undefined && (
          <ArenaEvidenceDrawer
            modelName={nameOf(inspectedRun)}
            evaluation={inspectedEval}
            suite={inspectedSuite}
            onOpenFile={(filePath) => openFileDiff(inspectedRun, filePath)}
            onClose={() => setInspected(undefined)}
          />
        )}
      </Expand>

      <Expand open={panel === "review"}>
        <ArenaReviewPanel groupId={groupId} session={session} onClose={() => setPanel("none")} />
      </Expand>
      <ArenaReviews groupId={groupId} project={project.id} />

      <Expand open={panel === "apply" && session.status !== "ended"}>
        <ArenaApplyPanel
          key={session.id}
          groupId={groupId}
          session={session}
          modelName={nameOf(session)}
          onApplied={(result) => {
            setAppliedBanner(result)
            setPanel("none")
            void refreshComparison()
          }}
          onClose={() => setPanel("none")}
        />
      </Expand>

      <Expand open={panel === "combine" && comparison !== undefined}>
        {comparison !== undefined && (
          <ArenaCombinePanel
            groupId={groupId}
            projectId={project.id}
            runs={comparison.runs}
            nameOf={nameOf}
            onCombined={(combined) => {
              setPanel("none")
              void refreshComparison()
              pick(combined)
            }}
            onClose={() => setPanel("none")}
          />
        )}
      </Expand>

      {!decided && session.status !== "ended" && (
        <ArenaFooter
          key={session.id}
          groupId={groupId}
          kept={session}
          name={nameOf(session)}
          runs={runs}
          baseBranch={arena?.baseBranch ?? null}
          decision={arena?.decision ?? null}
          onEnd={project.settings.worktreeOnEnd}
          canApply={!isWorking(session) && currentHasChanges}
          canCombine={canCombine}
          panel={panel}
          onPanel={setPanel}
          onUpdated={(next) => storeComparison(next)}
        />
      )}
      {error !== undefined && (
        <p role="alert" className="px-3.75 pt-1.5 pb-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}

function DecisionBanner({
  decision,
  runs,
  nameOf,
}: {
  readonly decision: NonNullable<ArenaInfo["decision"]>
  readonly runs: ReadonlyArray<Session>
  readonly nameOf: (run: Session) => string
}) {
  const chosen = runs.find((run) => run.id === decision.sessionId)
  const label = chosen === undefined ? "selected run" : nameOf(chosen)
  const text =
    decision.kind === "applied"
      ? `Applied ${label} to ${decision.targetBranch ?? "checkout"}${decision.recoveryRef ? ` · recovery ${decision.recoveryRef}` : ""}`
      : decision.kind === "combined"
        ? `Combined files from ${plural(decision.sourceSessions.length, "candidate")} into ${label}`
        : `Kept ${label}`
  return (
    <div className="mx-1 mb-1 flex items-center gap-1.5 rounded-xl bg-muted/60 px-3 py-1.5 text-xs text-muted-foreground">
      <Sparkles className="size-3.5 shrink-0 text-primary" />
      <span className="truncate">{text}</span>
    </div>
  )
}

function ArenaRow({
  run,
  name,
  figures,
  suites,
  picked,
  onPick,
  onInspect,
  onOpenDiff,
}: {
  readonly run: Session
  readonly name: string
  readonly figures: CompareRun | undefined
  readonly suites: ArenaInfo["suites"]
  readonly picked: boolean
  readonly onPick: () => void
  readonly onInspect: (suiteName?: string) => void
  readonly onOpenDiff: () => void
}) {
  const changes = figures === undefined ? undefined : runChanges(figures)
  const evaluation = figures?.evaluation ?? null
  const headline = evaluationHeadline(evaluation)
  const spent =
    figures === undefined || figures.workingMs === 0 ? "—" : formatSpan(figures.workingMs)
  const tokens = figures === undefined ? 0 : totalTokens(figures.amount)
  const usage =
    figures === undefined
      ? "—"
      : (formatCost(figures.amount) ?? (tokens === 0 ? "—" : `${formatCount(tokens)} tok`))

  return (
    <tr
      className={cn(
        "border-b border-border/30 last:border-b-0 transition-colors hover:bg-accent/60",
        picked && "bg-accent",
      )}
    >
      <td className="py-1.5 pr-2 pl-1.5">
        <button
          type="button"
          aria-pressed={picked}
          onClick={onPick}
          className="flex min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ProviderIcon provider={run.provider} className="size-4 shrink-0" />
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-sm font-medium text-foreground">{name}</span>
              {run.effort != null && (
                <span className="rounded bg-muted px-1 py-0.25 text-[10px] text-muted-foreground">
                  {run.effort}
                </span>
              )}
              {run.status !== "idle" && run.status !== "ended" && (
                <ThreadStatus status={run.status} iconOnly />
              )}
              {run.unreadAt != null && !picked && (
                <span className="size-1.5 shrink-0 rounded-full bg-foreground" title="Unread">
                  <span className="sr-only">Unread</span>
                </span>
              )}
            </span>
            <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
              {statusSubnote(run, evaluation)}
            </span>
          </span>
        </button>
        {evaluation != null && evaluation.tamperedPaths.length > 0 && (
          <Hint label="Modified baseline tests or harness; evaluated against preserved baseline tests">
            <button
              type="button"
              onClick={() => onInspect(evaluation.suites[0]?.suite)}
              className="mt-0.5 ml-7 inline-flex items-center gap-1 rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning hover:bg-warning/25"
            >
              <ShieldAlert className="size-3" />
              <span>
                {evaluation.tamperedPaths.some((p) => p.kind === "test")
                  ? "Test edited"
                  : "Harness edited"}
              </span>
            </button>
          </Hint>
        )}
      </td>

      {suites.length > 0 ? (
        suites.map((suite) => {
          const suiteEval = evaluation?.suites.find((item) => item.suite === suite.name)
          return (
            <td key={suite.name} className="px-2 py-1.5 align-middle">
              {evaluation == null ? (
                <span className="text-muted-foreground">{isWorking(run) ? "…" : "—"}</span>
              ) : evaluation.state === "running" ? (
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <Spinner className="size-3" />
                </span>
              ) : evaluation.comparability === "incomplete" ? (
                <button
                  type="button"
                  onClick={() => onInspect(suite.name)}
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-medium",
                    tonePillClass("warning"),
                  )}
                >
                  Incomplete
                </button>
              ) : suiteEval !== undefined ? (
                <button
                  type="button"
                  onClick={() => onInspect(suite.name)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-85",
                    tonePillClass(suiteTone(suiteEval.comparison)),
                  )}
                >
                  <span>{suiteStatusLabel(suiteEval.comparison)}</span>
                  {evaluation.freshness === "outdated" && (
                    <span className="opacity-75" title="Candidate changed after verification">
                      *
                    </span>
                  )}
                </button>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </td>
          )
        })
      ) : (
        <td className="px-2 py-1.5 align-middle">
          {headline !== undefined ? (
            <button
              type="button"
              onClick={() => onInspect(undefined)}
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                tonePillClass(headline.tone),
              )}
            >
              {headline.label}
            </button>
          ) : (
            <span className="text-muted-foreground">No checks</span>
          )}
        </td>
      )}

      <td className="px-2 py-1.5 text-right align-middle whitespace-nowrap">
        {run.status === "running" || changes === undefined ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <Hint label="Inspect changed files">
            <button
              type="button"
              onClick={onOpenDiff}
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <span>{plural(changes.files, "file")}</span>
              {changes.files > 0 && <ChangeCount added={changes.added} removed={changes.removed} />}
            </button>
          </Hint>
        )}
      </td>

      <td className="px-2 py-1.5 text-right align-middle whitespace-nowrap text-muted-foreground">
        {spent}
      </td>

      <td className="py-1.5 pr-2.5 pl-2 text-right align-middle whitespace-nowrap text-muted-foreground">
        {usage}
      </td>
    </tr>
  )
}

const STATUS_NOTE: Partial<Record<Session["status"], string>> = {
  waiting_for_human: "Needs input",
  error: "Stopped with an error",
  interrupted: "Interrupted",
  ended: "Ended",
}

const statusSubnote = (run: Session, evaluation: ArenaCandidateEvaluation | null): string => {
  if (run.status === "running") return "Working"
  const parts: Array<string> = []
  const status = STATUS_NOTE[run.status]
  if (status !== undefined) parts.push(status)
  if (evaluation?.freshness === "outdated") parts.push("Checks outdated")
  if (evaluation?.comparability === "incomparable") parts.push("Incomparable")
  return parts.join(" · ")
}

function ArenaFooter({
  groupId,
  kept,
  name,
  runs,
  baseBranch,
  decision,
  onEnd,
  canApply,
  canCombine,
  panel,
  onPanel,
  onUpdated,
}: {
  readonly groupId: string
  readonly kept: Session
  readonly name: string
  readonly runs: ReadonlyArray<Session>
  readonly baseBranch: string | null
  readonly decision: ArenaInfo["decision"]
  readonly onEnd: "ask" | "keep" | "remove"
  readonly canApply: boolean
  readonly canCombine: boolean
  readonly panel: ActivePanel
  readonly onPanel: (next: ActivePanel) => void
  readonly onUpdated: (comparison: GroupComparison) => void
}) {
  const keepRpc = useAtomSet(keepArenaRunAtom, { mode: "promiseExit" })
  const end = useAtomSet(endSessionAtom, { mode: "promiseExit" })
  const rename = useAtomSet(renameSessionAtom, { mode: "promiseExit" })
  const endOthersId = useId()
  const removeId = useId()
  const [endOthers, setEndOthers] = useState(false)
  const [removeChoice, setRemoveChoice] = useState<boolean>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const others = runs.filter((run) => run.id !== kept.id && run.status !== "ended")
  const isolated = others.some((run) => run.inWorktree)
  const remove = removeChoice ?? onEnd === "remove"
  const finished = runs.filter((run) => !isWorking(run)).length

  const keep = async (shouldEndOthers: boolean) => {
    setPending(true)
    setError(undefined)
    const exit = await keepRpc({
      payload: {
        groupId,
        sessionId: kept.id,
        endOthers: shouldEndOthers,
        removeWorktrees: shouldEndOthers && isolated && remove,
      },
      reactivityKeys: [keys.sessions(kept.projectId)],
    })
    if (Exit.isFailure(exit)) {
      setPending(false)
      setError(describeCause(exit.cause))
      return
    }
    if (shouldEndOthers) {
      const title = runsTitle(runs)
      if (title !== kept.title) await rename({ payload: { sessionId: kept.id, title } })
    }
    onUpdated(exit.value)
    setPending(false)
    onPanel("none")
  }

  const cleanupOthers = async () => {
    setPending(true)
    setError(undefined)
    for (const run of others) {
      const exit = await end({
        payload: { sessionId: run.id, removeWorktree: run.inWorktree && remove },
        reactivityKeys: [keys.sessions(run.projectId)],
      })
      if (Exit.isFailure(exit)) {
        setPending(false)
        setError(describeCause(exit.cause))
        return
      }
    }
    const title = runsTitle(runs)
    if (title !== kept.title) await rename({ payload: { sessionId: kept.id, title } })
    setPending(false)
    onPanel("none")
  }

  if (panel === "keep") {
    return (
      <>
        <p className="px-3.75 pt-2.5 pb-1 text-2sm">
          Keep {name}?{" "}
          {endOthers
            ? others.length === 1
              ? "The other run stops. Its branch stays."
              : `The other ${others.length} runs stop. Their branches stay.`
            : "Alternative runs stay available until you choose cleanup."}
          {endOthers && isolated && remove && " Changes they did not commit are lost."}
        </p>
        {error !== undefined && (
          <p role="alert" className="px-3.75 pb-1 text-xs text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3 px-3.75 pb-1">
          <span className="flex items-center gap-2">
            <Checkbox
              id={endOthersId}
              checked={endOthers}
              onCheckedChange={(checked) => setEndOthers(checked === true)}
            />
            <Label htmlFor={endOthersId} className="text-xs font-normal text-muted-foreground">
              End other {plural(others.length, "run")} now
            </Label>
          </span>
          {endOthers && isolated && onEnd !== "keep" && (
            <span className="flex items-center gap-2">
              <Checkbox
                id={removeId}
                checked={remove}
                onCheckedChange={(checked) => setRemoveChoice(checked === true)}
              />
              <Label
                htmlFor={removeId}
                className="text-xs font-normal text-muted-foreground"
                title="With any uncommitted changes in them"
              >
                {others.length === 1 ? "Delete its worktree too" : "Delete their worktrees too"}
              </Label>
            </span>
          )}
        </div>
        <Footer>
          <span className="flex-1" />
          <Button
            variant="muted"
            size="sm"
            className="h-8 rounded-full px-3"
            disabled={pending}
            onClick={() => onPanel("none")}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            className="h-8 rounded-full px-3"
            disabled={pending}
            onClick={() => void keep(endOthers)}
          >
            {pending && <Spinner />}
            Keep {name}
          </Button>
        </Footer>
      </>
    )
  }

  if (panel === "cleanup") {
    return (
      <>
        <p className="px-3.75 pt-2.5 pb-1 text-2sm">
          End the other {plural(others.length, "run")} and keep {name}? Their branches stay.
          {isolated && remove && " Uncommitted changes in their worktrees will be lost."}
        </p>
        {error !== undefined && (
          <p role="alert" className="px-3.75 pb-1 text-xs text-destructive">
            {error}
          </p>
        )}
        <Footer>
          <span className="flex min-w-0 flex-1 items-center gap-2 pl-3.75">
            {isolated && onEnd !== "keep" && (
              <>
                <Checkbox
                  id={removeId}
                  checked={remove}
                  onCheckedChange={(checked) => setRemoveChoice(checked === true)}
                />
                <Label
                  htmlFor={removeId}
                  className="min-w-0 text-xs font-normal text-muted-foreground"
                >
                  {others.length === 1 ? "Delete its worktree too" : "Delete their worktrees too"}
                </Label>
              </>
            )}
          </span>
          <Button
            variant="muted"
            size="sm"
            className="h-8 rounded-full px-3"
            disabled={pending}
            onClick={() => onPanel("none")}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            className="h-8 rounded-full px-3"
            disabled={pending}
            onClick={() => void cleanupOthers()}
          >
            {pending && <Spinner />}
            Clean up
          </Button>
        </Footer>
      </>
    )
  }

  return (
    <Footer>
      <span className="min-w-0 flex-1 truncate pl-3.75 text-xs text-muted-foreground">
        {finished < runs.length
          ? `${finished} of ${runs.length} finished`
          : `Messages go to ${name}`}
      </span>
      <div className="flex flex-wrap items-center gap-1">
        {canCombine && (
          <Button
            variant="muted"
            size="sm"
            className="h-8 rounded-full px-3"
            onClick={() => onPanel(panel === "combine" ? "none" : "combine")}
          >
            <GitMerge className="size-3.5" />
            <span>Combine</span>
          </Button>
        )}
        {decision !== null && others.length > 0 && (
          <Button
            variant="muted"
            size="sm"
            className="h-8 rounded-full px-3"
            onClick={() => onPanel("cleanup")}
          >
            Clean up others
          </Button>
        )}
        <Button
          variant="muted"
          size="sm"
          className="h-8 min-w-0 rounded-full px-3"
          disabled={!canApply}
          onClick={() => onPanel(panel === "apply" ? "none" : "apply")}
        >
          <span className="truncate">Apply to {baseBranch ?? "branch"}</span>
        </Button>
        <Button
          size="sm"
          className="h-8 min-w-0 rounded-full px-3"
          disabled={isWorking(kept)}
          onClick={() => onPanel("keep")}
        >
          <span className="truncate">Keep {name}</span>
        </Button>
      </div>
    </Footer>
  )
}

function Footer({ children }: { readonly children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-1 pt-1">{children}</div>
}

/** What the run you are reading changed. An open file stays open in the next run. */
export function RunFiles({
  session,
  groupId,
}: {
  readonly session: Session
  readonly groupId: string
}) {
  const runs = useGroupRuns(groupId)
  const comparison = useComparison(groupId)
  const diff = comparison?.runs.find((run) => run.session.id === session.id)?.diff ?? null
  const undecided = runs.filter((run) => run.status !== "ended").length > 1
  if (!undecided || isWorking(session) || diff === null || diff.files.length === 0) return null
  return <ChangedFiles diff={diff} groupId={groupId} root={session.worktreePath} />
}

function ChangedFiles({
  diff,
  groupId,
  root,
}: {
  readonly diff: WorkingTreeDiff
  readonly groupId: string
  readonly root: string
}) {
  const { view, change } = useCompareView(groupId)
  return (
    <section
      id={`arena-files-${groupId}`}
      aria-label="Changed files"
      className="tray flex flex-col border p-1 smooth-20"
    >
      <h2 className="flex min-h-9 items-center px-3.75 text-2sm font-medium">
        {plural(diff.files.length, "file")} changed
      </h2>
      <div className="well flex flex-col p-1 smooth-16">
        {diff.files.map((file) => (
          <FileDiffView
            key={file.filePath}
            file={file}
            flat
            editorRoot={root}
            open={view.file === file.filePath}
            onOpenChange={(open) => change({ file: open ? file.filePath : undefined })}
          />
        ))}
      </div>
    </section>
  )
}
