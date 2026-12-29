import { useAtomValue } from "@effect/atom-react"
import {
  type AgentProvider,
  isNoProject,
  MAX_MEMORY_LENGTH,
  MAX_RATIONALE_LENGTH,
  type Memory,
  MEMORY_CATEGORIES,
  MEMORY_CATEGORY_LABELS,
  type MemoryCategory,
  ProjectId,
  PROVIDER_NAMES,
} from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { type FormEvent, useId, useState } from "react"
import { Choice } from "@/components/Choice"
import { FeatureDialog } from "@/components/FeatureDialog"
import { InlineError } from "@/components/InlineError"
import { LabeledField } from "@/components/LabeledField"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DialogFooter } from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Textarea } from "@/components/ui/textarea"
import { projectsAtom } from "@/features/projects/atoms"
import { PROVIDER_IDS } from "@/features/providers/ProviderIcon"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import {
  changeMemoryAtom,
  EVERY_PROJECT,
  memoriesAtom,
  memoryDialog,
  type MemoryRequest,
  saveMemoryAtom,
} from "./atoms.ts"
import { rivalsOfDraft } from "./memories.ts"

const CATEGORIES = MEMORY_CATEGORIES.map((value) => ({
  value,
  label: MEMORY_CATEGORY_LABELS[value],
}))

export function SaveMemoryDialog() {
  return (
    <FeatureDialog
      state={memoryDialog}
      title="Project memory"
      description="New threads get the entries you approve, whichever agent runs them. An entry never allows a command or a file change."
    >
      {(request, close) => (
        <MemoryForm
          key={request.editing?.id ?? request.statement}
          request={request}
          onDone={close}
        />
      )}
    </FeatureDialog>
  )
}

function MemoryForm({
  request,
  onDone,
}: {
  readonly request: MemoryRequest
  readonly onDone: () => void
}) {
  const id = useId()
  const { editing } = request
  const projects = useAtomValue(projectsAtom)
  const list = AsyncResult.isSuccess(projects) ? projects.value : []
  const home =
    request.projectId !== null && isNoProject(request.projectId) ? null : request.projectId
  const [scope, setScope] = useState<string>(home ?? EVERY_PROJECT)
  const [statement, setStatement] = useState(request.statement)
  const [rationale, setRationale] = useState(editing?.rationale ?? "")
  const [category, setCategory] = useState<MemoryCategory>(
    editing?.category ?? request.category ?? "convention",
  )
  const [providers, setProviders] = useState<ReadonlySet<AgentProvider>>(
    new Set(editing?.providers ?? PROVIDER_IDS),
  )
  const [replaced, setReplaced] = useState<string>()
  const [problem, setProblem] = useState<string>()
  const save = useAction(saveMemoryAtom)
  const change = useAction(changeMemoryAtom)
  const known = useAtomValue(memoriesAtom(scope))
  const memories: ReadonlyArray<Memory> = AsyncResult.isSuccess(known) ? known.value.memories : []
  const projectId = scope === EVERY_PROJECT ? null : ProjectId.make(scope)
  const rivals = rivalsOfDraft({ statement, projectId, id: editing?.id }, memories)
  const error = problem ?? save.error ?? change.error

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (statement.trim() === "") return setProblem("Write what the agents should remember.")
    if (providers.size === 0) return setProblem("Share it with at least one agent.")
    setProblem(undefined)
    const shared = providers.size === PROVIDER_IDS.length ? null : [...providers]
    const fields = { category, statement: statement.trim(), rationale, providers: shared }
    const exit =
      editing === undefined
        ? await save.run({
            payload: {
              memory: { ...fields, projectId, pinned: false, source: request.source },
              ...(replaced === undefined ? {} : { supersedes: replaced }),
            },
            reactivityKeys: [keys.memory],
          })
        : await change.run({
            payload: { id: editing.id, change: { _tag: "Edit", ...fields } },
            reactivityKeys: [keys.memory],
          })
    if (Exit.isSuccess(exit)) onDone()
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-col">
      <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="p-3.5">
        <div className="flex flex-col gap-4">
          <LabeledField label="Remember this" htmlFor={`${id}-statement`}>
            <Textarea
              id={`${id}-statement`}
              value={statement}
              autoFocus
              rows={3}
              maxLength={MAX_MEMORY_LENGTH}
              placeholder="Use npm for this project"
              onChange={(event) => {
                setStatement(event.target.value)
                setProblem(undefined)
              }}
            />
          </LabeledField>
          <div className="grid gap-4 sm:grid-cols-2">
            <LabeledField label="Used in" htmlFor={`${id}-scope`}>
              <Choice
                id={`${id}-scope`}
                className="w-full"
                disabled={editing !== undefined}
                value={scope}
                onChange={setScope}
                options={[
                  ...list.map((project) => ({ value: project.id as string, label: project.name })),
                  { value: EVERY_PROJECT, label: "Every project" },
                ]}
              />
            </LabeledField>
            <LabeledField label="Kind" htmlFor={`${id}-category`}>
              <Choice
                id={`${id}-category`}
                className="w-full"
                value={category}
                onChange={setCategory}
                options={CATEGORIES}
              />
            </LabeledField>
          </div>
          <LabeledField label="Why (optional)" htmlFor={`${id}-why`}>
            <Textarea
              id={`${id}-why`}
              value={rationale}
              rows={2}
              maxLength={MAX_RATIONALE_LENGTH}
              onChange={(event) => setRationale(event.target.value)}
            />
          </LabeledField>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="pb-1.5 text-sm font-medium">Share with</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {PROVIDER_IDS.map((provider) => (
                <label key={provider} className="flex items-center gap-2 text-2sm">
                  <Checkbox
                    checked={providers.has(provider)}
                    onCheckedChange={(checked) =>
                      setProviders((current) => {
                        const next = new Set(current)
                        if (checked === true) next.add(provider)
                        else next.delete(provider)
                        return next
                      })
                    }
                  />
                  {PROVIDER_NAMES[provider]}
                </label>
              ))}
            </div>
          </fieldset>
          {rivals.length > 0 && (
            <section aria-label="Similar entries" className="flex flex-col gap-2">
              {rivals.map(({ kind, memory }) => (
                <div key={memory.id} className="flex items-start gap-3 text-2sm">
                  <p className="min-w-0 flex-1 wrap-anywhere">
                    <span className="font-medium text-warning">
                      {kind === "contradiction" ? "Goes against" : "Already saved"}:
                    </span>{" "}
                    {memory.statement}
                  </p>
                  {editing === undefined && (
                    <label className="flex shrink-0 items-center gap-2">
                      <Checkbox
                        checked={replaced === memory.id}
                        onCheckedChange={(checked) =>
                          setReplaced(checked === true ? memory.id : undefined)
                        }
                      />
                      Replace it
                    </label>
                  )}
                </div>
              ))}
            </section>
          )}
        </div>
      </ScrollArea>
      {error !== undefined && <InlineError className="px-3 pt-2">{error}</InlineError>}
      <DialogFooter>
        <Button type="button" variant="muted" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.pending || change.pending}>
          {editing === undefined ? "Save" : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  )
}
