import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  isNoProject,
  MAX_MERGED_BRANCHES,
  type MergeCandidate,
  type MergeCheck,
  plural,
  type Project,
  type ProjectId,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowDown, ArrowLeft, ArrowUp } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { Hinted } from "@/components/Hint"
import { Choice } from "@/components/Choice"
import { IconButton } from "@/components/IconButton"
import { InlineError } from "@/components/InlineError"
import { Pills } from "@/components/Pills"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { appPanel, type AppPanelRequest } from "@/features/layout/appPanelState"
import { projectsAtom } from "@/features/projects/atoms"
import { GuestHeader, PaneFooter, PaneWell } from "@/features/session/panel/Pane"
import { describeCause } from "@/lib/errors"
import { checkMergeAtom, mergeCandidatesAtom } from "./atoms.ts"
import { conflictDraft, reorderBranches } from "./mergeCheck.ts"
import { MergeResult } from "./MergeResult.tsx"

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
  const loadCandidates = useAtomSet(mergeCandidatesAtom, { mode: "promiseExit" })
  const checkMerge = useAtomSet(checkMergeAtom, { mode: "promiseExit" })
  const navigate = useNavigate()

  const [candidates, setCandidates] = useState<ReadonlyArray<MergeCandidate>>()
  const [checked, setChecked] = useState<MergeCheck>()
  const [view, setView] = useState<"branches" | "result">("branches")
  const [target, setTarget] = useState(project.defaultBranch ?? "")
  const [picked, setPicked] = useState(initial)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string>()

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
      setPicked((current) => current.filter(has).slice(0, MAX_MERGED_BRANCHES))
    })
    return () => {
      live = false
    }
  }, [loadCandidates, project.id])

  const start = async (into: string, branches: ReadonlyArray<string>) => {
    setChecking(true)
    setError(undefined)
    const exit = await checkMerge({
      payload: { projectId: project.id, targetBranch: into, branches },
    })
    setChecking(false)
    if (Exit.isFailure(exit)) return setError(describeCause(exit.cause))
    setChecked(exit.value)
    setView("result")
  }

  return (
    <>
      {checked !== undefined && (
        <Pills
          label="View"
          className="border-b border-(--frame) px-3.5 py-2"
          value={view}
          onChange={setView}
          options={[
            { value: "branches", label: "Branches" },
            { value: "result", label: "Result" },
          ]}
        />
      )}
      {error !== undefined && <InlineError className="px-3.5 py-2">{error}</InlineError>}
      {view === "result" && checked !== undefined ? (
        <ScrollArea className="min-h-0 flex-1">
          <MergeResult
            check={checked}
            pending={checking}
            onRerun={(reversed) => {
              const branches = checked.steps.map(({ branch }) => branch)
              void start(checked.targetBranch, reversed ? branches.toReversed() : branches)
            }}
            onAskAgent={() => {
              leave()
              void navigate({
                to: "/",
                search: { project: checked.projectId, prompt: conflictDraft(checked) },
              })
            }}
          />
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
            <span className="flex-1" />
            <Hinted hint={picked.length < 2 ? "Pick at least two branches" : null}>
              <Button
                size="sm"
                disabled={
                  picked.length < 2 || target === "" || checking || candidates === undefined
                }
                onClick={() => void start(target, picked)}
              >
                {checking && <Spinner />}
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
  readonly candidates: ReadonlyArray<MergeCandidate> | undefined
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
  const full = picked.length >= MAX_MERGED_BRANCHES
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
              {full ? `Other branches, ${MAX_MERGED_BRANCHES} is the most` : "Other branches"}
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
  readonly candidate: MergeCandidate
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
