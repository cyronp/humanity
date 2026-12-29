import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  checkSuitesOf,
  formatDuration,
  MAX_SIMULATION_BRANCHES,
  type MergeSimulation,
  type MergeSimulationCandidate,
  plural,
  type Project,
  type ProjectId,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  CheckCircle2,
  GitBranch,
  GitMerge,
  MessageSquarePlus,
  Play,
  RefreshCw,
  Search,
  Square,
  XCircle,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { projectsAtom } from "@/features/projects/atoms"
import { openSettings } from "@/features/settings/settings"
import { describeCause } from "@/lib/errors"
import {
  buildInvestigationDraft,
  causeLabel,
  causeTone,
  excludedUncommittedSummary,
  reorderBranches,
  type SimTone,
  simulationStatusLabel,
  simulationStatusTone,
} from "./helpers.ts"
import {
  cancelMergeSimulationAtom,
  closeMergeSimulator,
  listSimulationsAtom,
  narrowMergeSimulationAtom,
  runMergeSimulationAtom,
  simulationCandidatesAtom,
  useMergeSimulatorState,
} from "./state.ts"

const POLL_MS = 1500

const pillClass = (tone: SimTone): string => {
  switch (tone) {
    case "success":
      return "bg-success/12 text-success"
    case "destructive":
      return "bg-destructive/12 text-destructive"
    case "warning":
      return "bg-warning/15 text-warning"
    case "muted":
      return "bg-muted text-muted-foreground"
  }
}

export function MergeSimulatorDialog() {
  const state = useMergeSimulatorState()
  const projectsResult = useAtomValue(projectsAtom)
  const projects = useMemo(
    () => (AsyncResult.isSuccess(projectsResult) ? projectsResult.value : []),
    [projectsResult],
  )
  return (
    <Dialog
      open={state.open}
      onOpenChange={(open) => {
        if (!open) closeMergeSimulator()
      }}
    >
      <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b px-5 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <GitMerge className="size-4 text-primary" />
            <span>Merge simulator</span>
          </DialogTitle>
          <DialogDescription>
            Combine committed branches in a temporary detached worktree and run approved project
            checks without touching your branches or working files.
          </DialogDescription>
        </DialogHeader>
        {state.open && (
          <MergeSimulatorBody
            key={`${state.projectId ?? projects[0]?.id ?? "none"}-${state.branches?.join(",") ?? ""}`}
            projects={projects}
            initialProjectId={state.projectId}
            initialTarget={state.targetBranch}
            initialBranches={state.branches}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function MergeSimulatorBody({
  projects,
  initialProjectId,
  initialTarget,
  initialBranches,
}: {
  readonly projects: ReadonlyArray<Project>
  readonly initialProjectId?: ProjectId | undefined
  readonly initialTarget?: string | undefined
  readonly initialBranches?: ReadonlyArray<string> | undefined
}) {
  const [selectedProjectId, setSelectedProjectId] = useState<ProjectId | undefined>(
    initialProjectId ?? projects[0]?.id,
  )
  const project = projects.find((item) => item.id === selectedProjectId) ?? projects[0]
  const loadCandidates = useAtomSet(simulationCandidatesAtom, { mode: "promiseExit" })
  const loadSimulations = useAtomSet(listSimulationsAtom, { mode: "promiseExit" })
  const runSim = useAtomSet(runMergeSimulationAtom, { mode: "promiseExit" })
  const narrowSim = useAtomSet(narrowMergeSimulationAtom, { mode: "promiseExit" })
  const cancelSim = useAtomSet(cancelMergeSimulationAtom, { mode: "promiseExit" })
  const navigate = useNavigate()

  const [candidates, setCandidates] = useState<ReadonlyArray<MergeSimulationCandidate>>([])
  const [simulations, setSimulations] = useState<ReadonlyArray<MergeSimulation>>([])
  const [targetBranch, setTargetBranch] = useState<string>(
    initialTarget ?? project?.defaultBranch ?? "",
  )
  const [selectedBranches, setSelectedBranches] = useState<ReadonlyArray<string>>(
    initialBranches ?? [],
  )
  const [runChecks, setRunChecks] = useState(true)
  const [starting, setStarting] = useState(false)
  const [narrowingId, setNarrowingId] = useState<string>()
  const [cancellingId, setCancellingId] = useState<string>()
  const [error, setError] = useState<string>()

  const hasRunning = simulations.some((sim) => sim.status === "running")
  const suites = project === undefined ? [] : checkSuitesOf(project.settings)

  useEffect(() => {
    if (project === undefined) return
    let live = true
    void Promise.all([
      loadCandidates({ payload: { projectId: project.id } }),
      loadSimulations({ payload: { projectId: project.id } }),
    ]).then(([candExit, simExit]) => {
      if (!live) return
      if (Exit.isSuccess(candExit)) {
        setCandidates(candExit.value)
        setTargetBranch((prev) =>
          candExit.value.some((c) => c.branch === prev)
            ? prev
            : (candExit.value.find((c) => c.isDefault)?.branch ?? candExit.value[0]?.branch ?? ""),
        )
        setSelectedBranches((prev) =>
          prev.filter((name) => candExit.value.some((c) => c.branch === name)),
        )
      } else {
        setError(describeCause(candExit.cause))
      }
      if (Exit.isSuccess(simExit)) {
        setSimulations(simExit.value)
      }
    })
    return () => {
      live = false
    }
  }, [loadCandidates, loadSimulations, project])

  useEffect(() => {
    if (project === undefined || !hasRunning) return
    let live = true
    const timer = window.setInterval(() => {
      void loadSimulations({ payload: { projectId: project.id } }).then((exit) => {
        if (!live || Exit.isFailure(exit)) return
        setSimulations(exit.value)
      })
    }, POLL_MS)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [hasRunning, loadSimulations, project])

  if (project === undefined) {
    return (
      <div className="p-6 text-center text-sm text-muted-foreground">
        Add a Git project first to simulate merging branches together.
      </div>
    )
  }

  const targetCandidate = candidates.find((item) => item.branch === targetBranch)
  const sourceCandidates = candidates.filter((item) => item.branch !== targetBranch)

  const toggleBranch = (branch: string) => {
    setSelectedBranches((prev) => {
      if (prev.includes(branch)) return prev.filter((item) => item !== branch)
      if (prev.length >= MAX_SIMULATION_BRANCHES) return prev
      return [...prev, branch]
    })
  }

  const startSimulation = async (
    target = targetBranch,
    branches = selectedBranches,
    checks = runChecks,
  ) => {
    if (branches.length < 2 || target === "") return
    setStarting(true)
    setError(undefined)
    const exit = await runSim({
      payload: {
        projectId: project.id,
        targetBranch: target,
        branches: [...branches],
        runChecks: checks,
      },
    })
    setStarting(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    setSimulations((prev) => [exit.value, ...prev.filter((item) => item.id !== exit.value.id)])
  }

  const handleNarrow = async (simulationId: string) => {
    setNarrowingId(simulationId)
    setError(undefined)
    const exit = await narrowSim({ payload: { simulationId } })
    setNarrowingId(undefined)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    setSimulations((prev) => prev.map((item) => (item.id === exit.value.id ? exit.value : item)))
  }

  const handleCancel = async (simulationId: string) => {
    setCancellingId(simulationId)
    setError(undefined)
    const exit = await cancelSim({ payload: { simulationId } })
    setCancellingId(undefined)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    setSimulations((prev) => prev.map((item) => (item.id === exit.value.id ? exit.value : item)))
  }

  const handleInvestigate = (simulation: MergeSimulation) => {
    const prompt = buildInvestigationDraft(simulation)
    closeMergeSimulator()
    void navigate({ to: "/", search: { project: simulation.projectId, prompt } })
  }

  const dirtySelected = [
    ...(targetCandidate !== undefined && targetCandidate.uncommittedFiles.length > 0
      ? [{ branch: targetCandidate.branch, files: targetCandidate.uncommittedFiles }]
      : []),
    ...selectedBranches.flatMap((name) => {
      const found = candidates.find((c) => c.branch === name)
      return found !== undefined && found.uncommittedFiles.length > 0
        ? [{ branch: found.branch, files: found.uncommittedFiles }]
        : []
    }),
  ]

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="space-y-4 p-5 text-xs">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Project</Label>
            <Select
              value={project.id}
              onValueChange={(value) => {
                setSelectedProjectId(value as ProjectId)
                setSelectedBranches([])
                setError(undefined)
              }}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {projects.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Target branch</Label>
            <Select
              value={targetBranch}
              onValueChange={(next) => {
                setTargetBranch(next)
                setSelectedBranches((prev) => prev.filter((item) => item !== next))
              }}
            >
              <SelectTrigger className="h-8 font-mono text-xs">
                <SelectValue placeholder="Choose target branch" />
              </SelectTrigger>
              <SelectContent>
                {candidates.map((item) => (
                  <SelectItem key={item.branch} value={item.branch}>
                    <span className="font-mono">{item.branch}</span>{" "}
                    <span className="text-muted-foreground">({item.commit.slice(0, 7)})</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-xs text-muted-foreground">
              Select 2–{MAX_SIMULATION_BRANCHES} committed branches to combine
            </Label>
            <span className="text-[11px] text-muted-foreground">
              {selectedBranches.length} selected
            </span>
          </div>
          {sourceCandidates.length < 2 ? (
            <p className="rounded-xl border border-border/60 bg-muted/25 p-3 text-muted-foreground">
              Need at least two non-target local branches in {project.name} to simulate a combined
              merge.
            </p>
          ) : (
            <div className="well max-h-44 divide-y divide-border/40 overflow-auto p-1 smooth-16">
              {sourceCandidates.map((item) => {
                const checked = selectedBranches.includes(item.branch)
                const order = selectedBranches.indexOf(item.branch)
                return (
                  <div
                    key={item.branch}
                    className="flex items-center justify-between gap-2 px-2 py-1.5"
                  >
                    <label className="flex min-w-0 flex-1 items-center gap-2">
                      <Checkbox
                        checked={checked}
                        disabled={!checked && selectedBranches.length >= MAX_SIMULATION_BRANCHES}
                        onCheckedChange={() => toggleBranch(item.branch)}
                      />
                      <GitBranch className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate font-mono text-foreground">{item.branch}</span>
                      <code className="shrink-0 text-[11px] text-muted-foreground">
                        {item.commit.slice(0, 7)}
                      </code>
                      {item.sessionTitle !== null && (
                        <span className="truncate text-[11px] text-muted-foreground">
                          · {item.sessionTitle}
                        </span>
                      )}
                      {item.uncommittedFiles.length > 0 && (
                        <span
                          className="shrink-0 rounded bg-warning/15 px-1.5 py-0.25 text-[10px] text-warning"
                          title={`Excluded uncommitted files: ${item.uncommittedFiles.join(", ")}`}
                        >
                          {plural(item.uncommittedFiles.length, "uncommitted file")} excluded
                        </span>
                      )}
                    </label>
                    {checked && (
                      <div className="flex shrink-0 items-center gap-0.5">
                        <span className="mr-1 font-mono text-[11px] text-muted-foreground">
                          #{order + 1}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Move ${item.branch} earlier`}
                          disabled={order === 0}
                          onClick={() =>
                            setSelectedBranches((prev) => reorderBranches(prev, order, "up"))
                          }
                        >
                          <ArrowUp className="size-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Move ${item.branch} later`}
                          disabled={order === selectedBranches.length - 1}
                          onClick={() =>
                            setSelectedBranches((prev) => reorderBranches(prev, order, "down"))
                          }
                        >
                          <ArrowDown className="size-3" />
                        </Button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {dirtySelected.length > 0 && (
          <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-2.5 text-warning">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <div className="space-y-0.5">
              <p className="font-medium">
                Uncommitted work is excluded from committed-branch simulation
              </p>
              {dirtySelected.map((entry) => (
                <p key={entry.branch} className="font-mono text-[11px]">
                  {entry.branch}: {entry.files.slice(0, 6).join(", ")}
                  {entry.files.length > 6 ? ` (+${entry.files.length - 6} more)` : ""}
                </p>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <Switch
              id="sim-run-checks"
              checked={runChecks && suites.length > 0}
              disabled={suites.length === 0}
              onCheckedChange={setRunChecks}
            />
            <Label htmlFor="sim-run-checks" className="text-xs font-normal">
              {suites.length > 0
                ? `Run ${plural(suites.length, "approved check")} (${suites.map((s) => s.name).join(", ")})`
                : "No project checks configured"}
            </Label>
            {suites.length === 0 && (
              <Button
                variant="link"
                size="xs"
                className="h-auto p-0 text-xs"
                onClick={() => {
                  closeMergeSimulator()
                  openSettings("projects", project.id)
                }}
              >
                Set up checks
              </Button>
            )}
          </div>
          <Button
            size="sm"
            disabled={selectedBranches.length < 2 || targetBranch === "" || starting}
            onClick={() => void startSimulation()}
          >
            {starting ? <Spinner /> : <Play className="size-3.5" />}
            Simulate merge
          </Button>
        </div>

        {error !== undefined && <ErrorNote title="Simulation error" message={error} />}

        {simulations.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-medium text-muted-foreground">Recent simulations</h3>
            {simulations.map((sim) => (
              <SimulationCard
                key={sim.id}
                simulation={sim}
                narrowing={narrowingId === sim.id}
                cancelling={cancellingId === sim.id}
                onNarrow={() => void handleNarrow(sim.id)}
                onCancel={() => void handleCancel(sim.id)}
                onRerun={(reversed) => {
                  const order = reversed
                    ? [...sim.branches.map((b) => b.branch)].reverse()
                    : sim.branches.map((b) => b.branch)
                  void startSimulation(sim.targetBranch, order, sim.suites.length > 0 || runChecks)
                }}
                onInvestigate={() => handleInvestigate(sim)}
              />
            ))}
          </div>
        )}
      </div>
    </ScrollArea>
  )
}

function SimulationCard({
  simulation,
  narrowing,
  cancelling,
  onNarrow,
  onCancel,
  onRerun,
  onInvestigate,
}: {
  readonly simulation: MergeSimulation
  readonly narrowing: boolean
  readonly cancelling: boolean
  readonly onNarrow: () => void
  readonly onCancel: () => void
  readonly onRerun: (reversed: boolean) => void
  readonly onInvestigate: () => void
}) {
  const excluded = excludedUncommittedSummary(simulation)
  const failed =
    simulation.status === "conflict" ||
    simulation.status === "checks_failed" ||
    simulation.status === "setup_error"

  return (
    <section
      aria-label={`Simulation on ${simulation.targetBranch}`}
      className="space-y-2.5 rounded-xl border border-border/70 bg-background/80 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium",
              pillClass(simulationStatusTone(simulation.status)),
            )}
          >
            {simulation.status === "running" && <Spinner className="size-3" />}
            {simulation.status === "passed" && <CheckCircle2 className="size-3" />}
            {failed && <XCircle className="size-3" />}
            <span>{simulationStatusLabel(simulation.status)}</span>
          </span>
          <span className="font-mono text-foreground">
            {simulation.targetBranch} ({simulation.targetCommit.slice(0, 7)})
          </span>
          <span className="text-muted-foreground">
            ← {simulation.branches.map((b) => b.branch).join(" + ")}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {simulation.status === "running" && (
            <Button variant="muted" size="xs" disabled={cancelling} onClick={onCancel}>
              {cancelling ? <Spinner /> : <Square className="size-3" />}
              Cancel
            </Button>
          )}
          {simulation.status !== "running" && (
            <Button variant="muted" size="xs" onClick={() => onRerun(false)}>
              <RefreshCw className="size-3" />
              Re-simulate
            </Button>
          )}
        </div>
      </div>

      {simulation.stale && (
        <div className="flex items-center gap-1.5 rounded-lg border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-warning">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span>
            Outdated — branch head moved:{" "}
            <span className="font-mono">{simulation.movedBranches.join(", ")}</span>
          </span>
        </div>
      )}

      {excluded.length > 0 && (
        <p className="text-[11px] text-muted-foreground">
          Excluded uncommitted work:{" "}
          {excluded.map((e) => `${e.branch} (${plural(e.files.length, "file")})`).join(", ")}
        </p>
      )}

      {simulation.error !== null && (
        <p role="alert" className="text-destructive">
          {simulation.error}
        </p>
      )}

      {simulation.steps.length > 0 && (
        <div className="space-y-1">
          {simulation.steps.map((step, index) => (
            <div
              key={`${step.branch}-${index}`}
              className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5"
            >
              <span className="font-mono text-[11px] text-muted-foreground">#{index + 1}</span>
              <span className="font-mono">{step.branch}</span>
              <code className="text-[11px] text-muted-foreground">{step.commit.slice(0, 7)}</code>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.25 text-[11px] font-medium",
                  pillClass(
                    step.outcome === "merged"
                      ? "success"
                      : step.outcome === "conflict"
                        ? "destructive"
                        : "muted",
                  ),
                )}
              >
                {step.outcome === "merged"
                  ? "Merged cleanly"
                  : step.outcome === "conflict"
                    ? "Conflict"
                    : "Skipped"}
              </span>
              {step.conflictingFiles.length > 0 && (
                <span className="font-mono text-[11px] text-destructive">
                  {step.conflictingFiles.join(", ")}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {simulation.suites.length > 0 && (
        <div className="space-y-1.5">
          {simulation.suites.map((suite) => (
            <details
              key={suite.suite}
              open={suite.result.outcome !== "passed"}
              className="rounded-lg border border-border/50 bg-muted/30 px-2.5 py-1.5"
            >
              <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                <span className="font-mono font-medium">{suite.suite}</span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.25 text-[11px] font-medium",
                    pillClass(causeTone(suite.cause)),
                  )}
                >
                  {causeLabel(suite.cause)}
                </span>
                {suite.baselineOutcome !== null && (
                  <span className="text-[11px] text-muted-foreground">
                    Baseline: {suite.baselineOutcome}
                  </span>
                )}
                {suite.result.durationMs != null && (
                  <span className="text-[11px] text-muted-foreground">
                    {formatDuration(suite.result.durationMs)}
                  </span>
                )}
              </summary>
              <div className="mt-2 space-y-1.5 border-t border-border/40 pt-2">
                <code className="block break-all text-[11px] text-muted-foreground">
                  {suite.result.command}
                </code>
                {suite.individualOutcomes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                    {suite.individualOutcomes.map((item) => (
                      <span
                        key={item.branch}
                        className="rounded bg-background/80 px-1.5 py-0.5 font-mono"
                      >
                        {item.branch}: {item.outcome ?? "not tested alone"}
                      </span>
                    ))}
                  </div>
                )}
                {suite.result.output !== "" && (
                  <pre className="max-h-36 overflow-auto rounded-md bg-background p-2 font-mono text-[11px] whitespace-pre-wrap break-all">
                    {suite.result.output}
                  </pre>
                )}
              </div>
            </details>
          ))}
        </div>
      )}

      {simulation.combinations.length > 1 && (
        <div className="space-y-1 border-t border-border/40 pt-2">
          <p className="text-[11px] font-medium text-muted-foreground">
            Combinations tested ({simulation.combinations.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {simulation.combinations.map((combo) => (
              <span
                key={combo.id}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px]",
                  pillClass(simulationStatusTone(combo.status)),
                )}
              >
                <span>{combo.branches.join(" + ")}</span>
                <span>· {simulationStatusLabel(combo.status)}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {failed && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border/40 pt-2">
          <Button variant="muted" size="xs" disabled={narrowing} onClick={onNarrow}>
            {narrowing ? <Spinner /> : <Search className="size-3" />}
            Narrow failure
          </Button>
          <Button variant="muted" size="xs" onClick={() => onRerun(true)}>
            <ArrowLeftRight className="size-3" />
            Try reverse order
          </Button>
          <Button variant="outline" size="xs" className="ml-auto" onClick={onInvestigate}>
            <MessageSquarePlus className="size-3" />
            Investigate in new thread
          </Button>
        </div>
      )}
    </section>
  )
}
