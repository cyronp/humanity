import { useAtomValue } from "@effect/atom-react"
import {
  expandTemplate,
  isNoProject,
  MAX_TEMPLATE_LENGTH,
  type PromptTemplate,
  templateVariables,
} from "@humanity/contracts"
import { Exit } from "effect"
import { type FormEvent, useId, useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { FeatureDialog } from "@/components/FeatureDialog"
import { InlineError } from "@/components/InlineError"
import { LabeledField } from "@/components/LabeledField"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DialogFooter } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { composerTarget } from "@/features/chat/composerBus"
import { Choice } from "@/components/Choice"
import { DEFAULT_MODEL, modelKey } from "@/features/providers/models"
import { PROVIDER_IDS } from "@/features/providers/ProviderIcon"
import { useProviderModels } from "@/features/providers/useProviderModels"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import {
  removeTemplateAtom,
  saveTemplateAtom,
  templatesAtom,
  templatesDialog,
  type TemplatesRequest,
} from "./atoms.ts"

const REFRESH = { reactivityKeys: [keys.templates] }
const ANY_MODEL = "any"

type View =
  | { readonly _tag: "List" }
  | { readonly _tag: "Use"; readonly template: PromptTemplate }
  | {
      readonly _tag: "Edit"
      readonly template: PromptTemplate | undefined
      readonly text: string
    }

export function TemplatesDialog() {
  return (
    <FeatureDialog
      state={templatesDialog}
      title="Prompt templates"
      description="A template fills the message box. You edit it there, and nothing is sent until you send it."
    >
      {(request, close) => <Templates key={request.composerKey} request={request} onDone={close} />}
    </FeatureDialog>
  )
}

function Templates({
  request,
  onDone,
}: {
  readonly request: TemplatesRequest
  readonly onDone: () => void
}) {
  const result = useAtomValue(templatesAtom)
  const [view, setView] = useState<View>({ _tag: "List" })
  const back = () => setView({ _tag: "List" })
  if (view._tag === "Use") {
    return <UseTemplate request={request} template={view.template} onBack={back} onDone={onDone} />
  }
  if (view._tag === "Edit") {
    return (
      <EditTemplate
        projectId={request.projectId}
        template={view.template}
        text={view.text}
        onDone={back}
      />
    )
  }
  return (
    <>
      <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="px-3.5 py-1">
        <AsyncView result={result} errorTitle="Could not read the templates">
          {(templates) => {
            const shown = templates.filter(
              (each) => each.projectId === null || each.projectId === request.projectId,
            )
            if (shown.length === 0) {
              return (
                <p className="py-6 text-center text-2sm text-muted-foreground">
                  None yet. A template can hold blanks, like {"{{ticket}}"}, filled in each time.
                </p>
              )
            }
            return (
              <ul className="divide-y divide-border/60">
                {shown.map((template) => (
                  <TemplateRow
                    key={template.id}
                    template={template}
                    onUse={() => setView({ _tag: "Use", template })}
                    onEdit={() => setView({ _tag: "Edit", template, text: template.text })}
                  />
                ))}
              </ul>
            )
          }}
        </AsyncView>
      </ScrollArea>
      <DialogFooter>
        <Button type="button" variant="muted" onClick={onDone}>
          Close
        </Button>
        <Button
          type="button"
          onClick={() => setView({ _tag: "Edit", template: undefined, text: request.draft })}
        >
          {request.draft.trim() === "" ? "New template" : "Save my draft as a template"}
        </Button>
      </DialogFooter>
    </>
  )
}

function TemplateRow({
  template,
  onUse,
  onEdit,
}: {
  readonly template: PromptTemplate
  readonly onUse: () => void
  readonly onEdit: () => void
}) {
  const remove = useAction(removeTemplateAtom)
  return (
    <li className="flex items-center gap-1 py-2">
      <button
        type="button"
        onClick={onUse}
        className="min-w-0 flex-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="block truncate text-sm font-medium">{template.name}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {template.projectId === null ? "Personal" : "This project"} · {template.text}
        </span>
        {remove.error !== undefined && <InlineError>{remove.error}</InlineError>}
      </button>
      <Button size="xs" variant="outline" onClick={onUse}>
        Use
      </Button>
      <Button size="xs" variant="ghost" onClick={onEdit}>
        Edit
      </Button>
      <Button
        size="xs"
        variant="ghost"
        aria-label={`Delete “${template.name}”`}
        disabled={remove.pending}
        onClick={() => void remove.run({ payload: { id: template.id }, ...REFRESH })}
      >
        Delete
      </Button>
    </li>
  )
}

function UseTemplate({
  request,
  template,
  onBack,
  onDone,
}: {
  readonly request: TemplatesRequest
  readonly template: PromptTemplate
  readonly onBack: () => void
  readonly onDone: () => void
}) {
  const id = useId()
  const variables = templateVariables(template.text)
  const [values, setValues] = useState<Readonly<Record<string, string>>>({})
  const [replace, setReplace] = useState(false)
  const { models, connected, answered } = useProviderModels()
  const wanted = template.model
  const found =
    wanted === null
      ? undefined
      : models[wanted.provider].find((model) => model.value === (wanted.model ?? DEFAULT_MODEL))
  const available = wanted !== null && found !== undefined && connected[wanted.provider]
  const [switches, setSwitches] = useState(request.composerKey.startsWith("project-"))
  const [problem, setProblem] = useState<string>()
  const drafted = composerTarget(request.composerKey)?.text() ?? ""
  const { text, missing } = expandTemplate(template, values)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (missing.length > 0) return setProblem(`Fill in ${missing.join(", ")}.`)
    const target = composerTarget(request.composerKey)
    if (target === undefined) {
      return setProblem("The message box can't take text right now. Answer the agent first.")
    }
    const current = target.text()
    target.fill(
      replace || current.trim() === "" ? text : `${current.trimEnd()}\n\n${text}`,
      template.files,
    )
    if (wanted !== null && available && switches) target.pickModel(wanted)
    onDone()
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-col">
      <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="p-3.5">
        <div className="flex flex-col gap-4">
          {variables.map((name, index) => (
            <LabeledField key={name} label={name} htmlFor={`${id}-${index}`}>
              <Textarea
                id={`${id}-${index}`}
                autoFocus={index === 0}
                rows={1}
                value={values[name] ?? ""}
                onChange={(event) => {
                  setValues((current) => ({ ...current, [name]: event.target.value }))
                  setProblem(undefined)
                }}
              />
            </LabeledField>
          ))}
          <section aria-label="Preview" className="flex flex-col gap-1.5">
            <h3 className="text-sm font-medium">Preview</h3>
            <p className="text-2sm whitespace-pre-wrap wrap-anywhere text-muted-foreground">
              {text}
            </p>
          </section>
          {wanted !== null &&
            (available ? (
              <label className="flex items-center gap-2 text-2sm">
                <Checkbox
                  checked={switches}
                  onCheckedChange={(checked) => setSwitches(checked === true)}
                />
                Also switch to {found.displayName}
              </label>
            ) : (
              answered[wanted.provider] && (
                <p className="text-2sm text-warning">
                  {wanted.model ?? "Its model"} is not available here. The message will use the
                  model that is picked now. Edit the template to choose another.
                </p>
              )
            ))}
          {drafted.trim() !== "" && (
            <ToggleGroup
              type="single"
              aria-label="What happens to your draft"
              value={replace ? "replace" : "keep"}
              onValueChange={(next) => next !== "" && setReplace(next === "replace")}
            >
              <ToggleGroupItem value="keep">Add after my draft</ToggleGroupItem>
              <ToggleGroupItem value="replace">Replace my draft</ToggleGroupItem>
            </ToggleGroup>
          )}
        </div>
      </ScrollArea>
      {problem !== undefined && <InlineError className="px-3 pt-2">{problem}</InlineError>}
      <DialogFooter>
        <Button type="button" variant="muted" onClick={onBack}>
          Back
        </Button>
        <Button type="submit">Put in the message box</Button>
      </DialogFooter>
    </form>
  )
}

function EditTemplate({
  projectId,
  template,
  text: initialText,
  onDone,
}: {
  readonly projectId: TemplatesRequest["projectId"]
  readonly template: PromptTemplate | undefined
  readonly text: string
  readonly onDone: () => void
}) {
  const id = useId()
  const plain = isNoProject(projectId)
  const [name, setName] = useState(template?.name ?? "")
  const [text, setText] = useState(initialText)
  const [files, setFiles] = useState((template?.files ?? []).join("\n"))
  const [personal, setPersonal] = useState(plain || template?.projectId === null)
  const { models, connected } = useProviderModels()
  const offered = PROVIDER_IDS.filter((provider) => connected[provider]).flatMap(
    (provider) => models[provider],
  )
  const [model, setModel] = useState(
    template?.model == null
      ? ANY_MODEL
      : modelKey({
          provider: template.model.provider,
          value: template.model.model ?? DEFAULT_MODEL,
        }),
  )
  const [problem, setProblem] = useState<string>()
  const save = useAction(saveTemplateAtom)
  const error = problem ?? save.error
  const variables = templateVariables(text)
  const options = [
    { value: ANY_MODEL, label: "The one picked then" },
    ...offered.map((each) => ({ value: modelKey(each), label: each.displayName })),
  ]
  const kept = options.some((option) => option.value === model)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (name.trim() === "") return setProblem("Name the template.")
    if (text.trim() === "") return setProblem("Write what it says.")
    const picked = offered.find((each) => modelKey(each) === model)
    const exit = await save.run({
      payload: {
        template: {
          ...(template === undefined ? {} : { id: template.id }),
          projectId: personal ? null : projectId,
          name: name.trim(),
          text,
          files: [
            ...new Set(
              files
                .split("\n")
                .map((file) => file.trim().replace(/^@/, ""))
                .filter((file) => file !== ""),
            ),
          ],
          model:
            picked !== undefined
              ? {
                  provider: picked.provider,
                  model: picked.value === DEFAULT_MODEL ? null : picked.value,
                }
              : model === ANY_MODEL
                ? null
                : (template?.model ?? null),
        },
      },
      ...REFRESH,
    })
    if (Exit.isSuccess(exit)) onDone()
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-col">
      <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="p-3.5">
        <div className="flex flex-col gap-4">
          <LabeledField label="Name" htmlFor={`${id}-name`}>
            <Input
              id={`${id}-name`}
              autoFocus
              maxLength={80}
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                setProblem(undefined)
              }}
            />
          </LabeledField>
          <LabeledField
            label="Message"
            htmlFor={`${id}-text`}
            hint={
              variables.length === 0
                ? "Write {{name}} where something changes each time."
                : `Asks for ${variables.join(", ")}.`
            }
          >
            <Textarea
              id={`${id}-text`}
              rows={7}
              maxLength={MAX_TEMPLATE_LENGTH}
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                setProblem(undefined)
              }}
            />
          </LabeledField>
          <LabeledField
            label="Files (optional)"
            htmlFor={`${id}-files`}
            hint="One path per line, from the root of the project. Each is read when the message is sent."
          >
            <Textarea
              id={`${id}-files`}
              className="font-mono"
              rows={2}
              value={files}
              onChange={(event) => setFiles(event.target.value)}
            />
          </LabeledField>
          <div className="flex flex-wrap items-end gap-4">
            <LabeledField label="Model" htmlFor={`${id}-model`}>
              <Choice
                id={`${id}-model`}
                value={model}
                onChange={setModel}
                options={
                  kept
                    ? options
                    : [
                        ...options,
                        { value: model, label: `${template?.model?.model} (unavailable)` },
                      ]
                }
              />
            </LabeledField>
          </div>
          {!plain && (
            <label className="flex items-center gap-2 text-2sm">
              <Checkbox
                checked={personal}
                onCheckedChange={(checked) => setPersonal(checked === true)}
              />
              Offer it in every project
            </label>
          )}
        </div>
      </ScrollArea>
      {error !== undefined && <InlineError className="px-3 pt-2">{error}</InlineError>}
      <DialogFooter>
        <Button type="button" variant="muted" onClick={onDone}>
          Back
        </Button>
        <Button type="submit" disabled={save.pending}>
          Save template
        </Button>
      </DialogFooter>
    </form>
  )
}
