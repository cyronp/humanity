import { MAX_RATIONALE_LENGTH } from "@humanity/contracts"
import { Exit } from "effect"
import { type FormEvent, useId, useState } from "react"
import { FeatureDialog } from "@/components/FeatureDialog"
import { InlineError } from "@/components/InlineError"
import { LabeledField } from "@/components/LabeledField"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DialogFooter } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import {
  decisionDialog,
  type DecisionRequest,
  saveArchitectureDecisionAtom,
  saveMemoryAtom,
} from "./atoms.ts"

export function DecisionDialog() {
  return (
    <FeatureDialog
      state={decisionDialog}
      title="Architecture decision"
      description="A choice you made about this project, and why. It never gives an agent a permission."
    >
      {(request, close) => (
        <DecisionForm
          key={`${request.editing?.id ?? ""}:${request.replaces?.id ?? ""}:${request.title}`}
          request={request}
          onDone={close}
        />
      )}
    </FeatureDialog>
  )
}

const dayOf = (iso: string) => {
  const date = new Date(iso)
  const two = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

function DecisionForm({
  request,
  onDone,
}: {
  readonly request: DecisionRequest
  readonly onDone: () => void
}) {
  const id = useId()
  const { editing, replaces } = request
  const [title, setTitle] = useState(request.title)
  const [rationale, setRationale] = useState(editing?.rationale ?? "")
  const [initialDay] = useState(() => dayOf(editing?.decidedAt ?? new Date().toISOString()))
  const [day, setDay] = useState(initialDay)
  const [remember, setRemember] = useState(false)
  const [memoryId, setMemoryId] = useState(editing?.memoryId ?? null)
  const [problem, setProblem] = useState<string>()
  const save = useAction(saveArchitectureDecisionAtom)
  const saveMemory = useAction(saveMemoryAtom)
  const error = problem ?? saveMemory.error ?? save.error

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (title.trim() === "") return setProblem("Write what you decided.")
    setProblem(undefined)
    let linked = memoryId
    if (remember && linked === null) {
      const exit = await saveMemory.run({
        payload: {
          memory: {
            projectId: request.projectId,
            category: "decision",
            statement: title.trim(),
            rationale,
            pinned: false,
            providers: null,
            source: { ...request.source, kind: "decision" },
          },
        },
        reactivityKeys: [keys.memory],
      })
      if (Exit.isFailure(exit)) return
      linked = exit.value.id
      setMemoryId(linked)
    }
    const decidedAt =
      day === initialDay && editing !== undefined
        ? editing.decidedAt
        : day === ""
          ? undefined
          : new Date(`${day}T12:00:00`).toISOString()
    const exit = await save.run({
      payload: {
        decision: {
          ...(editing === undefined ? {} : { id: editing.id }),
          ...(replaces === undefined ? {} : { supersedes: replaces.id }),
          ...(decidedAt === undefined ? {} : { decidedAt }),
          projectId: request.projectId,
          title: title.trim(),
          rationale,
          memoryId: linked,
          source: editing?.source ?? request.source,
        },
      },
      reactivityKeys: [keys.memory],
    })
    if (Exit.isSuccess(exit)) onDone()
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-col">
      <div className="well flex min-h-0 flex-col gap-4 overflow-y-auto p-3.5 smooth-16">
        {replaces !== undefined && (
          <p className="text-2sm text-muted-foreground">
            Replaces <span className="font-medium text-foreground">{replaces.title}</span>.
          </p>
        )}
        <LabeledField label="Decision" htmlFor={`${id}-title`}>
          <Input
            id={`${id}-title`}
            value={title}
            autoFocus
            maxLength={300}
            placeholder="Keep data in SQLite"
            onChange={(event) => {
              setTitle(event.target.value)
              setProblem(undefined)
            }}
          />
        </LabeledField>
        <LabeledField label="Why" htmlFor={`${id}-why`}>
          <Textarea
            id={`${id}-why`}
            value={rationale}
            rows={4}
            maxLength={MAX_RATIONALE_LENGTH}
            onChange={(event) => setRationale(event.target.value)}
          />
        </LabeledField>
        <LabeledField label="Decided on" htmlFor={`${id}-day`}>
          <Input
            id={`${id}-day`}
            type="date"
            className="w-44"
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        </LabeledField>
        {memoryId === null ? (
          <label className="flex items-center gap-2 text-2sm">
            <Checkbox
              checked={remember}
              onCheckedChange={(checked) => setRemember(checked === true)}
            />
            Also save it to project memory, for new threads
          </label>
        ) : (
          <p className="text-2sm text-muted-foreground">Linked to an entry of project memory.</p>
        )}
      </div>
      {error !== undefined && <InlineError className="px-3 pt-2">{error}</InlineError>}
      <DialogFooter>
        <Button type="button" variant="muted" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.pending || saveMemory.pending}>
          Save decision
        </Button>
      </DialogFooter>
    </form>
  )
}
