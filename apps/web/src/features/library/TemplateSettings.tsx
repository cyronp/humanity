import { useAtomValue } from "@effect/atom-react"
import {
  MAX_TEMPLATE_LENGTH,
  type ModelDefault,
  plural,
  ProjectId,
  type PromptTemplate,
  templateVariables,
} from "@humanity/contracts"
import { Exit } from "effect"
import { Plus } from "lucide-react"
import { type KeyboardEvent, useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { InlineChoice } from "@/components/InlineMenu"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { SettingsFrame, SettingsScroll } from "@/features/settings/SettingsLayout"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { removeTemplateAtom, saveTemplateAtom, templatesAtom } from "./atoms.ts"
import { TemplateText } from "./TemplateText.tsx"
import { EVERY, useProjectScopes, useTemplateModels, useWantedModel } from "./templates.ts"

const REFRESH = { reactivityKeys: [keys.templates] }

export function TemplateSettings() {
  const result = useAtomValue(templatesAtom)
  const [adding, setAdding] = useState(false)
  return (
    <SettingsFrame
      id="settings-templates"
      title="Templates"
      item={
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto rounded-full"
          aria-expanded={adding}
          onClick={() => setAdding(true)}
        >
          <Plus />
          Add
        </Button>
      }
    >
      <SettingsScroll>
        <p className="pb-4 text-2sm text-muted-foreground">
          Type / in an empty message box to use one, and Tab to go from blank to blank.
        </p>
        {adding && (
          <TemplateCard template={undefined} onDone={() => setAdding(false)} className="mb-4" />
        )}
        <AsyncView result={result} errorTitle="Could not read the templates">
          {(templates) =>
            templates.length === 0 && !adding ? (
              <p className="py-6 text-2sm text-muted-foreground">
                None yet. Write a message, then pick “Save this as a template” under +.
              </p>
            ) : (
              <ul className="divide-y divide-border/60">
                {templates.map((template) => (
                  <TemplateRow key={template.id} template={template} />
                ))}
              </ul>
            )
          }
        </AsyncView>
      </SettingsScroll>
    </SettingsFrame>
  )
}

function TemplateRow({ template }: { readonly template: PromptTemplate }) {
  const remove = useAction(removeTemplateAtom)
  const scopes = useProjectScopes()
  const about = useWantedModel()
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <li className="py-2.5">
        <TemplateCard template={template} onDone={() => setEditing(false)} />
      </li>
    )
  }
  const scope = scopes.find((each) => each.value === (template.projectId ?? EVERY))?.label
  const details = [
    scope === undefined ? "Removed project" : `For ${scope}`,
    template.model === null ? undefined : modelNote(template.model, about),
    template.files.length === 0 ? undefined : plural(template.files.length, "file"),
  ].filter((part) => part !== undefined)
  return (
    <li className="flex items-start gap-1 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium wrap-anywhere">{template.name}</p>
        <TemplateText text={template.text} className="line-clamp-2 text-2sm wrap-anywhere" />
        <p className="text-xs text-muted-foreground">{details.join(" · ")}</p>
        {remove.error !== undefined && <InlineError>{remove.error}</InlineError>}
      </div>
      <Button size="xs" variant="ghost" onClick={() => setEditing(true)}>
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

const modelNote = (model: ModelDefault, about: ReturnType<typeof useWantedModel>): string => {
  const { name, answered, available } = about(model)
  return answered && !available ? `${name}, not available here` : `with ${name}`
}

const FIELD =
  "field-sizing-content w-full resize-none bg-transparent outline-none placeholder:text-muted-foreground/70"

function TemplateCard({
  template,
  onDone,
  className,
}: {
  readonly template: PromptTemplate | undefined
  readonly onDone: () => void
  readonly className?: string
}) {
  const scopes = useProjectScopes()
  const { own, options, read } = useTemplateModels(template)
  const [name, setName] = useState(template?.name ?? "")
  const [text, setText] = useState(template?.text ?? "")
  const [files, setFiles] = useState((template?.files ?? []).join("\n"))
  const [lists, setLists] = useState(files !== "")
  const [scope, setScope] = useState<string>(template?.projectId ?? EVERY)
  const [chosenModel, setModel] = useState<string>()
  const [problem, setProblem] = useState<string>()
  const save = useAction(saveTemplateAtom)
  const model = chosenModel ?? own
  const variables = templateVariables(text)

  const submit = async () => {
    if (name.trim() === "") return setProblem("Name the template.")
    if (text.trim() === "") return setProblem("Write what it says.")
    setProblem(undefined)
    const paths = files
      .split("\n")
      .map((file) => file.trim().replace(/^@/, ""))
      .filter((file) => file !== "")
    const exit = await save.run({
      payload: {
        template: {
          ...(template === undefined ? {} : { id: template.id }),
          projectId: scope === EVERY ? null : ProjectId.make(scope),
          name: name.trim(),
          text,
          files: [...new Set(paths)],
          model: read(model),
        },
      },
      ...REFRESH,
    })
    if (Exit.isSuccess(exit)) onDone()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      if (!save.pending) void submit()
    }
  }
  const error = problem ?? save.error

  return (
    <section
      aria-label={template === undefined ? "New template" : `Edit “${template.name}”`}
      onKeyDown={onKeyDown}
      className={className}
    >
      <div className="flex min-w-0 flex-col gap-2 border px-4 py-3.5 smooth-16">
        <input
          autoFocus
          aria-label="Name"
          placeholder="Name"
          maxLength={80}
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            setProblem(undefined)
          }}
          className="w-full bg-transparent text-sm leading-6 font-medium outline-none placeholder:text-muted-foreground/70"
        />
        <textarea
          aria-label="Message"
          rows={2}
          maxLength={MAX_TEMPLATE_LENGTH}
          placeholder="Review {{branch}} and list what could break."
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setProblem(undefined)
          }}
          className={`${FIELD} max-h-80 text-2sm leading-5`}
        />
        {lists ? (
          <textarea
            aria-label="Files, one path on each line"
            rows={1}
            placeholder="One path on each line, from the root of the project"
            value={files}
            onChange={(event) => setFiles(event.target.value)}
            className={`${FIELD} max-h-40 font-mono text-xs leading-5 text-muted-foreground`}
          />
        ) : (
          <Button
            size="xs"
            variant="muted"
            className="-ml-1.5 w-fit"
            onClick={() => setLists(true)}
          >
            <Plus />
            Mention files
          </Button>
        )}
        <p className="pt-1 text-2sm leading-6 text-muted-foreground">
          For <InlineChoice label="Offered in" value={scope} options={scopes} onChange={setScope} />
          , with <InlineChoice
            label="Model"
            value={model}
            options={options}
            onChange={setModel}
          />.{" "}
          {variables.length === 0
            ? "Write {{name}} where something changes."
            : `Asks for ${variables.join(", ")}.`}
        </p>
        {error !== undefined && <InlineError>{error}</InlineError>}
        <div className="-mr-2 -mb-1.5 flex justify-end gap-1.5">
          <Button size="sm" variant="muted" disabled={save.pending} onClick={onDone}>
            Cancel
          </Button>
          <Button size="sm" disabled={save.pending} onClick={() => void submit()}>
            Save
          </Button>
        </div>
      </div>
    </section>
  )
}
