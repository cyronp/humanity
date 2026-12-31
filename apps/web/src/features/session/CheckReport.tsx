import { useAtomSet } from "@effect/atom-react"
import {
  type ChecksResult,
  formatDuration,
  type ProofOfWork,
  type Session,
} from "@humanity/contracts"
import { Exit } from "effect"
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  LoaderCircle,
} from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible"
import { openSettings } from "@/features/settings/settings"
import { showTerminal } from "@/features/terminal/showTerminal"
import { TerminalOutput } from "@/features/tools/CodeBlock"
import { StepContent } from "@/features/tools/StepRow"
import { VisualProof } from "@/features/visual/VisualProof"
import { useTool } from "@/features/workflow/useWorkflow"
import { describeCause } from "@/lib/errors"
import { proofOfWorkAtom } from "./atoms.ts"
import { useCheckSuites, useRunChecks } from "./ChecksButton.tsx"
import { useChecksState } from "./checks.ts"
import { type CheckEvidence, evidenceLabel, proofRows, verified } from "./proof.ts"
import { ProofChecklist, type ProofSources } from "./ProofChecklist.tsx"
import { ReportSection } from "./ReportSection.tsx"
import type { TurnCheck } from "./turnResult.ts"
import { Swap } from "@/components/motion/Swap"

type Tone = TurnCheck["tone"] | "none"

export function CheckIcon({ tone, none }: { readonly tone: Tone; readonly none?: ReactNode }) {
  return (
    <Swap id={tone}>
      <ToneIcon tone={tone} none={none} />
    </Swap>
  )
}

function ToneIcon({ tone, none }: { readonly tone: Tone; readonly none?: ReactNode }) {
  switch (tone) {
    case "running":
      return <LoaderCircle aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
    case "passed":
      return <CircleCheck aria-hidden="true" className="size-3.5 shrink-0 text-success" />
    case "failed":
      return <CircleAlert aria-hidden="true" className="size-3.5 shrink-0 text-destructive" />
    case "unsure":
      return <CircleHelp aria-hidden="true" className="size-3.5 shrink-0 text-warning" />
    case "none":
      return none ?? <CircleDashed aria-hidden="true" className="size-3.5 shrink-0" />
  }
}

const toneOf = (latest: CheckEvidence | undefined): Tone => {
  if (latest === undefined) return "none"
  if (latest.run.state === "running") return "running"
  if (verified(latest)) return "passed"
  return latest.suite.result?.outcome === "failed" ? "failed" : "unsure"
}

const ROW = "flex min-h-7.5 min-w-0 items-center gap-2 pr-2 pl-3.5"

export function CheckResults({
  sessionId,
  results,
}: {
  readonly sessionId: string
  readonly results: ReadonlyArray<ChecksResult>
}) {
  return (
    <div className="py-1.5">
      {results.map(({ suite, outcome, durationMs, terminalId }) => (
        <div key={suite} className={ROW}>
          <CheckIcon tone={outcome === "passed" || outcome === "failed" ? outcome : "unsure"} />
          <span className="truncate font-mono">{suite}</span>
          <span className="text-muted-foreground tabular-nums">{formatDuration(durationMs)}</span>
          {terminalId !== null && (
            <Button
              variant="muted"
              size="xs"
              className="ml-auto"
              onClick={() => showTerminal(sessionId, terminalId)}
            >
              Terminal
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}

export function CheckReport({
  session,
  sources,
}: {
  readonly session: Session
  readonly sources: ProofSources
}) {
  const suites = useCheckSuites(session)
  const visualChecks = useTool("visualChecks")
  const load = useAtomSet(proofOfWorkAtom, { mode: "promiseExit" })
  const runChecks = useRunChecks(session)
  const state = useChecksState(session.id)
  const [proof, setProof] = useState<ProofOfWork>()
  const [error, setError] = useState<string>()
  const [refresh, setRefresh] = useState(0)
  const running = proof?.runs.some((run) => run.state === "running") === true
  const busy = running || state?._tag === "running"
  const canRun = session.status !== "ended" && suites.length > 0

  useEffect(() => {
    let live = true
    let pending = false
    const update = async () => {
      if (pending || document.hidden) return
      pending = true
      const exit = await load({ payload: { sessionId: session.id } })
      pending = false
      if (!live) return
      if (Exit.isFailure(exit)) {
        setProof(undefined)
        setError(describeCause(exit.cause))
      } else {
        setProof(exit.value)
        setError(undefined)
      }
    }
    const reload = () => void update()
    reload()
    const timer = window.setInterval(reload, busy ? 2000 : 15000)
    window.addEventListener("focus", reload)
    return () => {
      live = false
      window.clearInterval(timer)
      window.removeEventListener("focus", reload)
    }
  }, [load, session.id, state, busy, refresh])

  const rows = proof === undefined ? undefined : proofRows(proof, suites)
  const passed = rows?.filter(({ latest }) => latest && verified(latest)).length ?? 0
  const missing = rows?.filter(({ latest }) => !latest).map(({ name }) => name) ?? []
  const outdated =
    rows
      ?.filter(
        ({ latest }) =>
          latest && (latest.suite.definitionChanged || latest.run.freshness === "outdated"),
      )
      .map(({ name }) => name) ?? []
  const again = (label: string, names?: ReadonlyArray<string>) => (
    <Button variant="muted" size="xs" disabled={busy} onClick={() => void runChecks(names)}>
      {label}
    </Button>
  )
  return (
    <>
      <ReportSection
        title="Checks"
        count={
          suites.length === 0
            ? "none set up"
            : rows !== undefined
              ? `${passed} of ${rows.length} passed`
              : error === undefined
                ? "loading…"
                : undefined
        }
        actions={
          <>
            {canRun && missing.length > 0 && missing.length < suites.length && (
              <>{again("Run missing", missing)}</>
            )}
            {canRun && outdated.length > 0 && outdated.length < suites.length && (
              <>{again("Run outdated", outdated)}</>
            )}
            {canRun && again(busy ? "Running…" : "Run all")}
            <Button
              variant="muted"
              size="xs"
              onClick={() => openSettings("projects", session.projectId)}
            >
              {suites.length > 0 ? "Edit" : "Set up"}
            </Button>
          </>
        }
      >
        {error !== undefined && (
          <p role="alert" className="px-3.5 pb-1.5 text-destructive">
            {error}
          </p>
        )}
        {rows?.map(({ name, latest, attempts }) => (
          <Collapsible key={name}>
            <div className={ROW}>
              <CollapsibleTrigger
                disabled={attempts.length === 0}
                className="group/check flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default"
              >
                <CheckIcon tone={toneOf(latest)} />
                <span className="truncate font-mono">{name}</span>
                <span className="truncate text-muted-foreground tabular-nums">
                  {evidenceLabel(latest)}
                  {latest?.suite.result?.durationMs != null &&
                    ` · ${formatDuration(latest.suite.result.durationMs)}`}
                </span>
                {attempts.length > 0 && (
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground transition-transform group-aria-expanded/check:rotate-90"
                  />
                )}
              </CollapsibleTrigger>
              {canRun && suites.length > 1 && (
                <Button
                  variant="muted"
                  size="xs"
                  disabled={busy}
                  onClick={() => void runChecks(name)}
                >
                  {latest === undefined ? "Run" : "Rerun"}
                </Button>
              )}
            </div>
            <StepContent className="pt-1 pr-3.5 pb-2 pl-[21px]">
              <div className="flex min-w-0 flex-col gap-3 border-l border-input pl-3.5">
                {attempts.map((attempt) => (
                  <Attempt key={attempt.run.id} attempt={attempt} session={session} />
                ))}
              </div>
            </StepContent>
          </Collapsible>
        ))}
        {(proof?.runs.length ?? 0) >= 20 && (
          <p className="px-3.5 pt-1 text-muted-foreground">Only recent runs are shown.</p>
        )}
      </ReportSection>
      {proof !== undefined && (
        <ProofChecklist
          session={session}
          sources={sources}
          proof={proof}
          refresh={() => setRefresh((n) => n + 1)}
        />
      )}
      {visualChecks && <VisualProof session={session} />}
    </>
  )
}

const RAN_BY = { human: "You", auto: "After the turn", agent: "Agent" }

function Attempt({
  attempt,
  session,
}: {
  readonly attempt: CheckEvidence
  readonly session: Session
}) {
  const { run, suite } = attempt
  const { result } = suite
  const terminal = result?.terminalId
  const facts = [
    RAN_BY[run.trigger],
    new Date(run.startedAt).toLocaleString(),
    evidenceLabel(attempt),
    ...(result?.durationMs == null ? [] : [formatDuration(result.durationMs)]),
    ...(result?.exitCode ? [`exit ${result.exitCode}`] : []),
    ...(run.revision ? [run.revision.head.slice(0, 8)] : []),
  ]
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex min-h-6 flex-wrap items-center gap-x-2 text-muted-foreground tabular-nums">
        {facts.join(" · ")}
        {terminal != null && (
          <Button variant="muted" size="xs" onClick={() => showTerminal(session.id, terminal)}>
            Terminal
          </Button>
        )}
      </div>
      {result && (
        <code className="font-mono leading-5 break-all">
          <span className="text-muted-foreground select-none">$ </span>
          {result.command}
        </code>
      )}
      {result?.output && <TerminalOutput text={result.output} />}
    </div>
  )
}
