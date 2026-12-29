import { useAtomValue } from "@effect/atom-react"
import { type ArchitectureDecision, MANUAL_SOURCE, ProjectId } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { Plus } from "lucide-react"
import { useDeferredValue, useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { Choice } from "@/components/Choice"
import { ConfirmRemove } from "@/components/ConfirmRemove"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { KeepCard } from "@/features/keep/KeepCard"
import { EditKept } from "@/features/keep/KeptHere"
import { projectsAtom } from "@/features/projects/atoms"
import { failureMessage } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import {
  architectureDecisionsAtom,
  EVERY_PROJECT,
  openMemories,
  removeArchitectureDecisionAtom,
} from "./atoms.ts"
import { MemorySourceLink } from "./MemorySettings.tsx"

export const matchesDecision = (decision: ArchitectureDecision, query: string): boolean => {
  const text =
    `${decision.title}\n${decision.rationale}\n${decision.source.label ?? ""}`.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

export function ArchitectureDecisions({
  scope,
  onScopeChange,
}: {
  readonly scope: string
  readonly onScopeChange: (scope: string) => void
}) {
  const projects = useAtomValue(projectsAtom)
  const list = AsyncResult.isSuccess(projects) ? projects.value : []
  const result = useAtomValue(architectureDecisionsAtom(scope))
  const [query, setQuery] = useState("")
  const sought = useDeferredValue(query.trim())
  const [adding, setAdding] = useState(false)
  return (
    <>
      <div className="flex flex-wrap gap-2 pb-2">
        <Choice
          label="Project"
          value={scope}
          onChange={onScopeChange}
          options={[
            { value: EVERY_PROJECT, label: "Every project" },
            ...list.map((project) => ({ value: project.id as string, label: project.name })),
          ]}
        />
        <Input
          type="search"
          aria-label="Search decisions"
          placeholder="Search decisions"
          className="min-w-40 flex-1"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {scope !== EVERY_PROJECT && (
          <Button variant="outline" aria-expanded={adding} onClick={() => setAdding(true)}>
            <Plus />
            Add
          </Button>
        )}
      </div>
      {adding && scope !== EVERY_PROJECT && (
        <KeepCard
          key={scope}
          request={{ projectId: ProjectId.make(scope), text: "", source: MANUAL_SOURCE }}
          kinds={["decision"]}
          onDone={() => setAdding(false)}
          className="mt-1 mb-3"
        />
      )}
      <AsyncView result={result} errorTitle="Could not read the decisions">
        {(decisions) => {
          const shown = decisions.filter((each) => sought === "" || matchesDecision(each, sought))
          if (decisions.length === 0) {
            return (
              <p className="py-6 text-2sm text-muted-foreground">
                No architecture decision saved yet. Use “Keep this” on a message
                {scope === EVERY_PROJECT ? ", or pick a project to add one." : ", or add one here."}
              </p>
            )
          }
          if (shown.length === 0) {
            return <p className="py-6 text-2sm text-muted-foreground">No decision matches.</p>
          }
          return (
            <ul className="divide-y divide-border/60">
              {shown.map((decision) => (
                <DecisionRow
                  key={decision.id}
                  decision={decision}
                  project={
                    scope === EVERY_PROJECT
                      ? list.find((project) => project.id === decision.projectId)?.name
                      : undefined
                  }
                  next={decisions.find((each) => each.id === decision.supersededBy)}
                  before={decisions.filter((each) => each.supersededBy === decision.id)}
                />
              ))}
            </ul>
          )
        }}
      </AsyncView>
    </>
  )
}

const goTo = (id: string) => {
  const row = document.getElementById(`decision-${id}`)
  row?.scrollIntoView({ block: "center" })
  row?.focus({ preventScroll: true })
}

function DecisionRow({
  decision,
  project,
  next,
  before,
}: {
  readonly decision: ArchitectureDecision
  readonly project: string | undefined
  readonly next: ArchitectureDecision | undefined
  readonly before: ReadonlyArray<ArchitectureDecision>
}) {
  const remove = useAction(removeArchitectureDecisionAtom)
  const { projectId, title } = decision
  const [open, setOpen] = useState<"edit" | "replace">()
  const close = () => setOpen(undefined)
  if (open === "edit") {
    return (
      <li className="py-3">
        <EditKept kept={{ kind: "decision", decision }} onDone={close} />
      </li>
    )
  }
  return (
    <li
      id={`decision-${decision.id}`}
      tabIndex={-1}
      className="flex flex-col gap-1 rounded-md py-3 outline-none focus:bg-muted/60"
    >
      <p className="text-sm font-medium wrap-anywhere">{title}</p>
      {decision.rationale !== "" && (
        <p className="text-2sm whitespace-pre-wrap wrap-anywhere text-muted-foreground">
          {decision.rationale}
        </p>
      )}
      <p className="flex flex-wrap gap-x-1.5 text-xs text-muted-foreground">
        <time dateTime={decision.decidedAt}>
          {new Date(decision.decidedAt).toLocaleDateString()}
        </time>
        {project !== undefined && <span>· {project}</span>}
        <MemorySourceLink memory={decision} />
      </p>
      {next !== undefined && <Related label="Replaced by" decision={next} />}
      {before.map((each) => (
        <Related key={each.id} label="Replaces" decision={each} />
      ))}
      <div className="-ml-2 flex flex-wrap items-center gap-1">
        <Button size="xs" variant="ghost" onClick={() => setOpen("edit")}>
          Edit
        </Button>
        {next === undefined && (
          <Button size="xs" variant="ghost" onClick={() => setOpen("replace")}>
            Replace
          </Button>
        )}
        {decision.memoryId !== null && (
          <Button size="xs" variant="ghost" onClick={() => openMemories(projectId)}>
            Show in memory
          </Button>
        )}
        <ConfirmRemove
          label={`Delete “${title}”`}
          title="Delete this decision?"
          description="Its entry in project memory, if it has one, stays."
          confirmLabel="Delete"
          onConfirm={async () =>
            failureMessage(
              await remove.run({ payload: { id: decision.id }, reactivityKeys: [keys.memory] }),
            )
          }
        />
      </div>
      {open === "replace" && (
        <KeepCard
          request={{ projectId, text: "", source: MANUAL_SOURCE }}
          kinds={["decision"]}
          replaces={decision}
          onDone={close}
          className="mt-1"
        />
      )}
    </li>
  )
}

function Related({
  label,
  decision,
}: {
  readonly label: string
  readonly decision: ArchitectureDecision
}) {
  return (
    <p className="text-2sm text-muted-foreground">
      {label}{" "}
      <button
        type="button"
        className="rounded-sm text-left text-foreground underline underline-offset-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => goTo(decision.id)}
      >
        {decision.title}
      </button>
    </p>
  )
}
