import {
  formatDuration,
  type MergeSimulation,
  plural,
  type SimulationStep,
  type SimulationSuiteResult,
} from "@humanity/contracts"
import { cn } from "cn"
import { ChevronRight, CircleAlert, CircleCheck, CircleDashed } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import {
  causeLabel,
  causeTone,
  excludedUncommittedSummary,
  type SimTone,
  simulationStatusLabel,
  simulationStatusTone,
} from "./helpers.ts"

const TONE: Readonly<Record<SimTone, string>> = {
  success: "text-success",
  destructive: "text-destructive",
  warning: "text-warning",
  muted: "text-muted-foreground",
}

function ToneIcon({ tone }: { readonly tone: SimTone }) {
  const Icon =
    tone === "success" ? CircleCheck : tone === "destructive" ? CircleAlert : CircleDashed
  return <Icon aria-hidden className={cn("size-3.5 shrink-0", TONE[tone])} />
}

/** One try at a merge: what happened to each branch, then to each check. */
export function MergeTry({
  simulation,
  latest,
  pending,
  onNarrow,
  onCancel,
  onRerun,
  onAskAgent,
}: {
  readonly simulation: MergeSimulation
  readonly latest: boolean
  readonly pending: boolean
  readonly onNarrow: () => void
  readonly onCancel: () => void
  readonly onRerun: (reversed: boolean) => void
  readonly onAskAgent: () => void
}) {
  const { status, branches, targetBranch, steps, suites, combinations, error } = simulation
  const tone = simulationStatusTone(status)
  const running = status === "running"
  const failed = tone === "destructive"
  const leftOut = excludedUncommittedSummary(simulation)
  const files = leftOut.reduce((sum, each) => sum + each.files.length, 0)
  return (
    <details open={latest} className="group/try text-2sm">
      <summary className="flex cursor-pointer list-none items-start gap-2 px-3.5 py-2.5 outline-none focus-visible:bg-foreground/5 [&::-webkit-details-marker]:hidden">
        <span className="flex h-5 items-center">
          {running ? <Spinner className="size-3.5" /> : <ToneIcon tone={tone} />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium">{simulationStatusLabel(status)}</span>
          <span className="font-mono text-xs wrap-anywhere text-muted-foreground">
            {branches.map(({ branch }) => branch).join(" + ")} into {targetBranch}
          </span>
        </span>
        <ChevronRight
          aria-hidden
          className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform group-open/try:rotate-90"
        />
      </summary>
      <div className="flex flex-col gap-3 px-3.5 pb-3 pl-9">
        {simulation.stale && (
          <p className="text-warning">
            {simulation.movedBranches.join(", ")} changed since, so this may no longer hold.
          </p>
        )}
        {files > 0 && (
          <p
            className="text-muted-foreground"
            title={leftOut.flatMap((each) => each.files).join("\n")}
          >
            {plural(files, "file")} not committed, so left out.
          </p>
        )}
        {error !== null && (
          <p role="alert" className="wrap-anywhere text-destructive">
            {error}
          </p>
        )}
        {steps.length > 0 && (
          <ol className="flex flex-col gap-1">
            {steps.map((step, index) => (
              <Step key={`${step.branch}-${index}`} step={step} />
            ))}
          </ol>
        )}
        {suites.map((suite) => (
          <Suite key={suite.suite} suite={suite} />
        ))}
        {combinations.length > 1 && (
          <div className="flex flex-col gap-1">
            <p className="text-xs text-muted-foreground">Combinations tried</p>
            {combinations.map((each) => (
              <p key={each.id} className="flex min-w-0 items-center gap-1.5">
                <ToneIcon tone={simulationStatusTone(each.status)} />
                <span className="min-w-0 truncate font-mono text-xs">
                  {each.branches.join(" + ")}
                </span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                  {simulationStatusLabel(each.status)}
                </span>
              </p>
            ))}
          </div>
        )}
        <div className="-ml-2 flex flex-wrap items-center gap-1">
          {failed && (
            <Button size="xs" variant="outline" onClick={onAskAgent}>
              Ask an agent to fix it
            </Button>
          )}
          {failed && (
            <Button size="xs" variant="muted" disabled={pending} onClick={onNarrow}>
              Find the cause
            </Button>
          )}
          {failed && branches.length > 1 && (
            <Button size="xs" variant="muted" disabled={pending} onClick={() => onRerun(true)}>
              Try the other order
            </Button>
          )}
          {running ? (
            <Button size="xs" variant="muted" disabled={pending} onClick={onCancel}>
              Stop
            </Button>
          ) : (
            <Button size="xs" variant="muted" disabled={pending} onClick={() => onRerun(false)}>
              Try again
            </Button>
          )}
        </div>
      </div>
    </details>
  )
}

const STEP: Readonly<
  Record<SimulationStep["outcome"], { readonly tone: SimTone; readonly label: string }>
> = {
  merged: { tone: "success", label: "Merged" },
  conflict: { tone: "destructive", label: "Conflict" },
  skipped: { tone: "muted", label: "Not reached" },
}

function Step({ step }: { readonly step: SimulationStep }) {
  const { tone, label } = STEP[step.outcome]
  return (
    <li className="flex min-w-0 flex-col">
      <span className="flex min-w-0 items-center gap-1.5">
        <ToneIcon tone={tone} />
        <span className="min-w-0 truncate font-mono text-xs">{step.branch}</span>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground">{label}</span>
      </span>
      {step.conflictingFiles.map((file) => (
        <span key={file} className="pl-5 font-mono text-xs wrap-anywhere text-destructive">
          {file}
        </span>
      ))}
    </li>
  )
}

function Suite({ suite }: { readonly suite: SimulationSuiteResult }) {
  const { result, cause, individualOutcomes } = suite
  return (
    <details open={result.outcome !== "passed"} className="group/suite">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ToneIcon tone={causeTone(cause)} />
        <span className="font-mono text-xs">{suite.suite}</span>
        <span className="text-xs text-muted-foreground">{causeLabel(cause)}</span>
        {result.durationMs != null && (
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            {formatDuration(result.durationMs)}
          </span>
        )}
      </summary>
      <div className="flex flex-col gap-1.5 pt-1.5 pl-5">
        {individualOutcomes.map(({ branch, outcome }) => (
          <p key={branch} className="flex min-w-0 gap-2 text-xs text-muted-foreground">
            <span className="min-w-0 truncate font-mono">{branch}</span>
            <span className="shrink-0">{outcome ?? "not tried"} alone</span>
          </p>
        ))}
        {result.output !== "" && (
          <pre className="max-h-48 overflow-auto rounded-md bg-foreground/5 p-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap">
            {result.output}
          </pre>
        )}
      </div>
    </details>
  )
}
