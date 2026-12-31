import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  checkSuitesOf,
  isNoProject,
  MAX_SIMULATION_BRANCHES,
  type MergeSimulation,
  type MergeSimulationCandidate,
  plural,
  type Project,
  type ProjectId,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowDown, ArrowLeft, ArrowUp } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { Hinted } from "@/components/Hint"
import { Choice } from "@/components/Choice"
import { IconButton } from "@/components/IconButton"
import { InlineError } from "@/components/InlineError"
import { Pills } from "@/components/Pills"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { appPanel, type AppPanelRequest } from "@/features/layout/appPanelState"
import { projectsAtom } from "@/features/projects/atoms"
import { GuestHeader, PaneFooter, PaneWell } from "@/features/session/panel/Pane"
import { openSettings } from "@/features/settings/settings"
import { describeCause } from "@/lib/errors"
import { buildInvestigationDraft, reorderBranches } from "./helpers.ts"
import { MergeTry } from "./MergeTry.tsx"
import {
  cancelMergeSimulationAtom,
  listSimulationsAtom,
  narrowMergeSimulationAtom,
  runMergeSimulationAtom,
  simulationCandidatesAtom,
} from "./state.ts"

const POLL_MS = 1500

type MergeRequest = Extract<AppPanelRequest, { kind: "merge" }>

/** Combines branches in a folder of their own, to see whether they go together before you merge. */
export default function MergePanel({
  request,
  onClose,
  leave,
}: {
  readonly request: MergeRequest
  readonly onClose: () => void
  /** Uncovers the page, where the panel covers it. */
  readonly leave: () => void
}) {
  const result = useAtomValue(projectsAtom)
  const [chosen, setChosen] = useState(request.projectId)
  const projects = (AsyncResult.isSuccess(result) ? result.value : []).filter(
    (project) => !isNoProject(project.id),
  )
  const project = projects.find((each) => each.id === chosen) ?? projects[0]
  const back = (projectId: ProjectId | undefined) => appPanel.show({ kind: "activity", projectId })
  return (
    <>
      <GuestHeader name="Try a merge" onClose={onClose}>
        {request.fromMap === true && (
          <IconButton
            variant="ghost"
            size="icon-sm"
            label="Back to what the agents work on"
            className="-mr-1 shrink-0 text-muted-foreground"
            onClick={() => back(project?.id)}
          >
            <ArrowLeft />
          </IconButton>
        )}
        <span className="shrink-0 pl-1.5 font-medium">Try a merge</span>
        {projects.length > 1 && project !== undefined && (
          <Choice
            label="Project"
            className="max-w-44 min-w-24 shrink-[4]"
            value={project.id as string}
            options={projects.map((each) => ({ value: each.id as string, label: each.name }))}
            onChange={(id) => setChosen(projects.find((each) => each.id === id)?.id)}
          />
        )}
      </GuestHeader>
      <PaneWell>
        {project === undefined ? (
          <p className="px-3.5 py-6 text-center text-2sm text-muted-foreground">
            Add a project first, to merge its branches here.
          </p>
        ) : (
          <Merge
            key={project.id}
            project={project}
            initial={
              project.id === (request.projectId ?? project.id) ? request.branches : undefined
            }
            leave={leave}
          />
        )}
      </PaneWell>
    </>
  )
}

const NONE: ReadonlyArray<string> = []

function Merge({
  project,
  initial = NONE,
  leave,
}: {
  readonly project: Project
  readonly initial: ReadonlyArray<string> | undefined
  readonly leave: () => void
}) {
  const loadCandidates = useAtomSet(simulationCandidatesAtom, { mode: "promiseExit" })
  const loadTries = useAtomSet(listSimulationsAtom, { mode: "promiseExit" })
  const runTry = useAtomSet(runMergeSimulationAtom, { mode: "promiseExit" })
  const narrowTry = useAtomSet(narrowMergeSimulationAtom, { mode: "promiseExit" })
  const cancelTry = useAtomSet(cancelMergeSimulationAtom, { mode: "promiseExit" })
  const navigate = useNavigate()

  const [candidates, setCandidates] = useState<ReadonlyArray<MergeSimulationCandidate>>()
  const [tries, setTries] = useState<ReadonlyArray<MergeSimulation>>([])
  const [view, setView] = useState<"branches" | "tries">("branches")
  const [target, setTarget] = useState(project.defaultBranch ?? "")
  const [picked, setPicked] = useState(initial)
  const [runChecks, setRunChecks] = useState(true)
  const [starting, setStarting] = useState(false)
  const [asked, setAsked] = useState<string>()
  const [error, setError] = useState<string>()

  const running = tries.some((each) => each.status === "running")
  const suites = checkSuitesOf(project.settings)

  useEffect(() => {
    let live = true
    void loadCandidates({ payload: { projectId: project.id } }).then((exit) => {
      if (!live) return
      if (Exit.isFailure(exit)) return setError(describeCause(exit.cause))
      const known = exit.value
      const has = (branch: string) => known.some((each) => each.branch === branch)
      setCandidates(known)
      setTarget((current) =>
        has(current) ? current : ((known.find((each) => each.isDefault) ?? known[0])?.branch ?? ""),
      )
      setPicked((current) => current.filter(has).slice(0, MAX_SIMULATION_BRANCHES))
    })
    void loadTries({ payload: { projectId: project.id } }).then((exit) => {
      if (!live || Exit.isFailure(exit)) return
      setTries(exit.value)
      if (initial.length === 0 && exit.value.some((each) => each.status === "running")) {
        setView("tries")
      }
    })
    return () => {
      live = false
    }
  }, [initial, loadCandidates, loadTries, project.id])

  useEffect(() => {
    if (!running) return
    let live = true
    const timer = window.setInterval(() => {
      void loadTries({ payload: { projectId: project.id } }).then((exit) => {
        if (live && Exit.isSuccess(exit)) setTries(exit.value)
      })
    }, POLL_MS)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [running, loadTries, project.id])

  const start = async (into: string, branches: ReadonlyArray<string>, checks: boolean) => {
    setStarting(true)
    setError(undefined)
    const exit = await runTry({
      payload: { projectId: project.id, targetBranch: into, branches, runChecks: checks },
    })
    setStarting(false)
    if (Exit.isFailure(exit)) return setError(describeCause(exit.cause))
    setTries((current) => [exit.value, ...current.filter((each) => each.id !== exit.value.id)])
    setView("tries")
  }

  const change = useCallback(async (id: string, run: typeof narrowTry | typeof cancelTry) => {
    setAsked(id)
    setError(undefined)
    const exit = await run({ payload: { simulationId: id } })
    setAsked(undefined)
    if (Exit.isFailure(exit)) return setError(describeCause(exit.cause))
    setTries((current) => current.map((each) => (each.id === exit.value.id ? exit.value : each)))
  }, [])

  const askAgent = (failed: MergeSimulation) => {
    leave()
    void navigate({
      to: "/",
      search: { project: failed.projectId, prompt: buildInvestigationDraft(failed) },
    })
  }

  return (
    <>
      {tries.length > 0 && (
        <Pills
          label="View"
          className="border-b border-(--frame) p-1.5"
          value={view}
          onChange={setView}
          options={[
            { value: "branches", label: "Branches" },
            { value: "tries", label: running ? "Tries, one running" : "Tries" },
          ]}
        />
      )}
      {error !== undefined && <InlineError className="px-3.5 py-2">{error}</InlineError>}
      {view === "tries" && tries.length > 0 ? (
        <ScrollArea className="min-h-0 flex-1">
          <ul className="divide-y divide-(--frame)">
            {tries.map((each, index) => (
              <li key={each.id}>
                <MergeTry
                  simulation={each}
                  latest={index === 0}
                  pending={asked === each.id || starting}
                  onNarrow={() => void change(each.id, narrowTry)}
                  onCancel={() => void change(each.id, cancelTry)}
                  onRerun={(reversed) => {
                    const branches = each.branches.map(({ branch }) => branch)
                    void start(
                      each.targetBranch,
                      reversed ? branches.toReversed() : branches,
                      each.suites.length > 0 || runChecks,
                    )
                  }}
                  onAskAgent={() => askAgent(each)}
                />
              </li>
            ))}
          </ul>
        </ScrollArea>
      ) : (
        <>
          <Branches
            candidates={candidates}
            failed={error !== undefined}
            target={target}
            picked={picked}
            onTarget={(next) => {
              setTarget(next)
              setPicked((current) => current.filter((each) => each !== next))
            }}
            onPicked={setPicked}
          />
          <PaneFooter>
            {suites.length > 0 ? (
              <Label
                className="min-w-0 flex-1 text-2sm font-normal"
                title={suites.map((suite) => suite.name).join(", ")}
              >
                <Switch checked={runChecks} onCheckedChange={setRunChecks} />
                <span className="truncate">Run the checks on the result</span>
              </Label>
            ) : (
              <span className="flex min-w-0 flex-1 items-center text-2sm text-muted-foreground">
                <span className="truncate">No checks yet.</span>
                <Button
                  variant="muted"
                  size="sm"
                  onClick={() => openSettings("projects", project.id)}
                >
                  Set up
                </Button>
              </span>
            )}
            <Hinted hint={picked.length < 2 ? "Pick at least two branches" : null}>
              <Button
                size="sm"
                disabled={
                  picked.length < 2 || target === "" || starting || candidates === undefined
                }
                onClick={() => void start(target, picked, runChecks)}
              >
                {starting && <Spinner />}
                Try merging
              </Button>
            </Hinted>
          </PaneFooter>
        </>
      )}
    </>
  )
}

function Branches({
  candidates,
  failed,
  target,
  picked,
  onTarget,
  onPicked,
}: {
  readonly candidates: ReadonlyArray<MergeSimulationCandidate> | undefined
  readonly failed: boolean
  readonly target: string
  readonly picked: ReadonlyArray<string>
  readonly onTarget: (branch: string) => void
  readonly onPicked: (branches: ReadonlyArray<string>) => void
}) {
  if (candidates === undefined) {
    return (
      <div className="flex flex-1 justify-center py-6">
        {!failed && <Spinner className="text-muted-foreground" />}
      </div>
    )
  }
  const others = candidates.filter((each) => each.branch !== target)
  if (others.length < 2) {
    return (
      <p className="flex-1 px-3.5 py-6 text-center text-2sm text-pretty text-muted-foreground">
        There is nothing to combine yet. It takes two branches besides {target || "the main one"}.
      </p>
    )
  }
  const chosen = picked.flatMap((branch) => others.filter((each) => each.branch === branch))
  const rest = others.filter((each) => !picked.includes(each.branch))
  const full = picked.length >= MAX_SIMULATION_BRANCHES
  const into = candidates.find((each) => each.branch === target)
  return (
    <ScrollArea className="min-h-0 flex-1" viewportClassName="px-3.5 py-3">
      <div className="flex flex-col gap-4 text-2sm">
        <p className="text-pretty text-muted-foreground">Your branches don&apos;t change.</p>
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="shrink-0">Merge into</span>
            <Choice
              label="Merge into"
              className="max-w-full min-w-0"
              value={target}
              options={candidates.map(({ branch }) => ({ value: branch, label: branch }))}
              onChange={onTarget}
            />
          </div>
          {into !== undefined && <LeftOut files={into.uncommittedFiles} />}
        </div>
        <section aria-label="Merged in this order" className="flex flex-col">
          <h3 className="pb-1 font-medium">
            {chosen.length > 1 ? "In this order" : "Pick two or more branches"}
          </h3>
          {chosen.map((each, index) => (
            <BranchRow
              key={each.branch}
              candidate={each}
              place={index + 1}
              onToggle={() => onPicked(picked.filter((branch) => branch !== each.branch))}
            >
              {chosen.length > 1 && (
                <>
                  <IconButton
                    variant="muted"
                    size="icon-xs"
                    label={`Merge ${each.branch} earlier`}
                    disabled={index === 0}
                    onClick={() => onPicked(reorderBranches(picked, index, "up"))}
                  >
                    <ArrowUp />
                  </IconButton>
                  <IconButton
                    variant="muted"
                    size="icon-xs"
                    label={`Merge ${each.branch} later`}
                    disabled={index === chosen.length - 1}
                    onClick={() => onPicked(reorderBranches(picked, index, "down"))}
                  >
                    <ArrowDown />
                  </IconButton>
                </>
              )}
            </BranchRow>
          ))}
          {chosen.length > 0 && rest.length > 0 && (
            <h3 className="pt-3 pb-1 font-medium">
              {full ? `Other branches, ${MAX_SIMULATION_BRANCHES} is the most` : "Other branches"}
            </h3>
          )}
          {rest.map((each) => (
            <BranchRow
              key={each.branch}
              candidate={each}
              disabled={full}
              onToggle={() => onPicked([...picked, each.branch])}
            />
          ))}
        </section>
      </div>
    </ScrollArea>
  )
}

function BranchRow({
  candidate,
  place,
  disabled = false,
  onToggle,
  children,
}: {
  readonly candidate: MergeSimulationCandidate
  /** Where it comes in the order, once picked. */
  readonly place?: number
  readonly disabled?: boolean
  readonly onToggle: () => void
  readonly children?: ReactNode
}) {
  const { branch, sessionTitle, uncommittedFiles } = candidate
  return (
    <div className="flex items-start gap-1 py-1.5">
      <label className="flex min-w-0 flex-1 items-start gap-2.5">
        <Checkbox
          className="mt-0.5"
          checked={place !== undefined}
          disabled={disabled}
          onCheckedChange={onToggle}
        />
        <span className="flex min-w-0 flex-col">
          <span className="truncate" title={branch}>
            {place !== undefined && (
              <span className="mr-1.5 text-muted-foreground tabular-nums">{place}</span>
            )}
            {sessionTitle ?? <code className="font-mono text-xs">{branch}</code>}
          </span>
          {sessionTitle !== null && (
            <code className="truncate font-mono text-xs text-muted-foreground">{branch}</code>
          )}
          <LeftOut files={uncommittedFiles} />
        </span>
      </label>
      {children}
    </div>
  )
}

function LeftOut({ files }: { readonly files: ReadonlyArray<string> }) {
  if (files.length === 0) return null
  return (
    <span className="text-xs text-warning" title={files.join("\n")}>
      {plural(files.length, "file")} not committed, so left out
    </span>
  )
}
