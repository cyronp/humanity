import {
  MAX_TEMPLATE_LENGTH,
  type ModelDefault,
  plural,
  type ProjectId,
  templateVariables,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { NotepadText, Shapes, X } from "lucide-react"
import { useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { ShelfRow, ShelfSlot } from "@/features/chat/ComposerShelf"
import type { PromptDraft } from "@/features/chat/PromptBox"
import { InlineChoice } from "@/components/InlineMenu"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { saveTemplateAtom } from "./atoms.ts"
import type { UsedTemplate } from "./blanks.ts"
import {
  ANY_MODEL,
  EVERY,
  sameModel,
  useTemplateModels,
  useTemplateScopes,
  useWantedModel,
} from "./templates.ts"

/** Which blanks of a template are left, and how to get to them. */
export function BlanksRow({
  draft,
  template,
}: {
  readonly draft: PromptDraft
  readonly template: UsedTemplate
}) {
  const names = [...new Set(draft.blanks.map((blank) => blank.name))]
  return (
    <ShelfRow
      urgency={draft.held ? "doing" : "note"}
      icon={<NotepadText />}
      tone={draft.held ? "warning" : "muted"}
      title={draft.held ? "Fill this in first:" : template.name}
      detail={
        draft.held
          ? names.join(", ")
          : `· ${plural(names.length, "blank")} left: ${names.join(", ")}`
      }
    >
      <Button type="button" variant="muted" size="xs" onClick={() => draft.goToBlank("next")}>
        Next
        <Kbd>Tab</Kbd>
      </Button>
      <IconButton
        type="button"
        variant="ghost"
        size="icon-xs"
        label="Leave the blanks as they are"
        onClick={() => {
          draft.forgetTemplate()
          draft.textarea.current?.focus()
        }}
      >
        <X />
      </IconButton>
    </ShelfRow>
  )
}

/** Offers the model a template was saved with, when it is not the one picked. */
export function TemplateModelRow({
  draft,
  current,
  onSwitch,
}: {
  readonly draft: PromptDraft
  readonly current: ModelDefault
  readonly onSwitch: (model: ModelDefault) => void
}) {
  const about = useWantedModel()
  const wanted = draft.template?.model ?? null
  if (draft.template === undefined || wanted === null || sameModel(wanted, current)) return null
  const { name, answered, available } = about(wanted)
  if (!available && !answered) return null
  return (
    <ShelfRow
      icon={<Shapes />}
      tone={available ? "muted" : "warning"}
      title={available ? `${draft.template.name} was saved with ${name}.` : `${name} is not here.`}
      detail={available ? undefined : "The message uses the model picked now."}
    >
      {available && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => {
            onSwitch(wanted)
            draft.textarea.current?.focus()
          }}
        >
          Use it
        </Button>
      )}
      <IconButton
        type="button"
        variant="ghost"
        size="icon-xs"
        label="Keep the model picked now"
        onClick={() => {
          draft.keepModel()
          draft.textarea.current?.focus()
        }}
      >
        <X />
      </IconButton>
    </ShelfRow>
  )
}

/** Names the draft, right above it, to use it again. */
export function SaveTemplateRow({
  draft,
  projectId,
}: {
  readonly draft: PromptDraft
  readonly projectId: ProjectId
}) {
  const scopes = useTemplateScopes(projectId)
  const { options, read } = useTemplateModels(undefined)
  const [name, setName] = useState("")
  const [scope, setScope] = useState(scopes[0]?.value ?? EVERY)
  const [model, setModel] = useState(ANY_MODEL)
  const [problem, setProblem] = useState<string>()
  const save = useAction(saveTemplateAtom)
  const trouble = problem ?? save.error
  const blanks = templateVariables(draft.text).length
  const close = () => {
    draft.setSaving(false)
    draft.textarea.current?.focus()
  }
  const submit = async () => {
    if (name.trim() === "") return setProblem("Give it a name first.")
    if (draft.text.trim() === "") return setProblem("Write the message first.")
    if (draft.text.length > MAX_TEMPLATE_LENGTH) return setProblem("It is too long for a template.")
    setProblem(undefined)
    const exit = await save.run({
      payload: {
        template: {
          projectId: scope === EVERY ? null : projectId,
          name: name.trim(),
          text: draft.text,
          files: draft.mentions.picked,
          model: read(model),
        },
      },
      reactivityKeys: [keys.templates],
    })
    if (Exit.isSuccess(exit)) close()
  }
  return (
    <ShelfSlot urgency="form">
      {(more) => (
        <div role="group" aria-label="Save this draft as a template">
          <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 py-1 pr-1.5 pl-3 text-2sm text-muted-foreground">
            <NotepadText aria-hidden className="size-3.5 shrink-0" />
            <input
              autoFocus
              aria-label="Name of the template"
              placeholder="Name this template"
              maxLength={80}
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                setProblem(undefined)
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                // The row is inside the message's form, which Enter would send.
                if (event.key === "Enter") {
                  event.preventDefault()
                  if (!save.pending) void submit()
                }
                if (event.key === "Escape") {
                  event.preventDefault()
                  event.stopPropagation()
                  close()
                }
              }}
              className="min-w-32 flex-1 bg-transparent font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground"
            />
            <span className="flex min-w-0 items-center gap-1">
              for
              <InlineChoice label="Offered in" value={scope} options={scopes} onChange={setScope} />
              with
              <InlineChoice label="Model" value={model} options={options} onChange={setModel} />
            </span>
            <span className="flex shrink-0 items-center gap-0.5">
              <Button type="button" size="xs" disabled={save.pending} onClick={() => void submit()}>
                Save
              </Button>
              <IconButton
                type="button"
                variant="ghost"
                size="icon-xs"
                label="Don't save it"
                onClick={close}
              >
                <X />
              </IconButton>
              {more}
            </span>
          </div>
          <p
            role={trouble === undefined ? undefined : "alert"}
            className={cn(
              "pr-3 pb-1.5 pl-8.5 text-xs",
              trouble === undefined ? "text-muted-foreground" : "text-destructive",
            )}
          >
            {trouble !== undefined
              ? trouble
              : blanks === 0
                ? "Write {{name}} in the message where something changes each time."
                : `${plural(blanks, "blank")} to fill in each time.`}
          </p>
        </div>
      )}
    </ShelfSlot>
  )
}
