import { useAtomSet } from "@effect/atom-react"
import { ADDED_PROVIDER, AgentProvider, PROVIDER_NAMES, type Skill } from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { Pencil, Plus, Sparkles } from "lucide-react"
import { type FormEvent, type ReactNode, useId, useState } from "react"
import { Hint } from "@/components/Hint"
import { ErrorNote } from "@/components/ErrorNote"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Item, ItemActions, ItemContent, ItemMedia } from "@/components/ui/item"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { keys } from "@/lib/rpc"
import { ConfirmRemove } from "@/components/ConfirmRemove"
import { LabeledField } from "@/components/LabeledField"
import { removeSkillAtom, saveSkillAtom, setSkillEnabledAtom } from "./atoms.ts"
import { checkSkill, skillSlug } from "./mcpForm.ts"
import { SETTINGS_HEADING } from "@/features/settings/SettingsResults"
import { FORM, LIST, LIST_ROW, TAG } from "./styles.ts"
import { useAction } from "@/lib/useAction"
import { failureMessage } from "@/lib/errors"

const reactivityKeys = [keys.extensions]

const INSTRUCTIONS_PLACEHOLDER = `# Reviewing SQL

1. Read every query the change touches.
2. Flag joins without an index and unbounded selects.
3. Suggest the fix; never edit migrations that already ran.`

type Editing = { readonly kind: "new" } | { readonly kind: "edit"; readonly skill: Skill }

export function SkillsSettings({
  skills,
  repositoryName,
}: {
  readonly skills: ReadonlyArray<Skill>
  readonly repositoryName: string | undefined
}) {
  const [editing, setEditing] = useState<Editing>()
  const own = skills.filter((skill) => skill.source === "humanity")
  const repository = skills.filter((skill) => skill.source === "project")
  const personal = skills.filter((skill) => skill.source === "user")

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-2sm text-muted-foreground">Available in every project.</p>
        <Button size="sm" onClick={() => setEditing({ kind: "new" })}>
          <Plus />
          Add skill
        </Button>
      </div>

      {editing?.kind === "new" && (
        <SkillEditor key="new" skill={undefined} onDone={() => setEditing(undefined)} />
      )}

      {own.length === 0 && editing === undefined ? (
        <p className="py-1 text-2sm text-muted-foreground">No skills yet.</p>
      ) : (
        <ul className={LIST}>
          {own.map((skill) =>
            editing?.kind === "edit" && editing.skill.name === skill.name ? (
              <li key={skill.name} className="py-2">
                <SkillEditor skill={skill} onDone={() => setEditing(undefined)} />
              </li>
            ) : (
              <SkillRow
                key={skill.name}
                skill={skill}
                onEdit={() => setEditing({ kind: "edit", skill })}
              />
            ),
          )}
        </ul>
      )}

      {groupByLocation(repository).map(([location, skills]) => (
        <SkillGroup
          key={`project:${location}`}
          heading={
            <>
              From {repositoryName ?? "the repository"}'s{" "}
              <code className="font-mono text-xs">{location}</code>
            </>
          }
          skills={skills}
        />
      ))}

      {personal.length > 0 && (
        <div className="flex flex-col gap-4 pt-5">
          <div className="flex flex-col gap-1">
            <h3 className={SETTINGS_HEADING}>From your agents</h3>
            <p className="text-2sm text-muted-foreground">
              Found on this computer. Shared between agents while Skills is on under Tools.
            </p>
          </div>
          {groupByLocation(personal).map(([location, skills]) => (
            <SkillGroup
              key={`user:${location}`}
              sub
              heading={
                location.startsWith("~") || location.startsWith("/") ? (
                  <code className="font-mono text-xs">{location}</code>
                ) : (
                  location
                )
              }
              skills={skills}
            />
          ))}
        </div>
      )}
    </div>
  )
}

const groupByLocation = (
  skills: ReadonlyArray<Skill>,
): ReadonlyArray<readonly [string, ReadonlyArray<Skill>]> => {
  const groups = new Map<string, Array<Skill>>()
  for (const skill of skills) {
    const group = groups.get(skill.location)
    if (group === undefined) groups.set(skill.location, [skill])
    else group.push(skill)
  }
  return [...groups]
}

function SkillGroup({
  heading,
  skills,
  sub = false,
}: {
  readonly heading: ReactNode
  readonly skills: ReadonlyArray<Skill>
  readonly sub?: boolean
}) {
  return (
    <div className={cn("flex flex-col gap-1", !sub && "pt-5")}>
      {sub ? (
        <h4 className="text-2sm font-medium text-muted-foreground">{heading}</h4>
      ) : (
        <h3 className={SETTINGS_HEADING}>{heading}</h3>
      )}
      <ul className={LIST}>
        {skills.map((skill) => (
          <SkillRow key={skill.name} skill={skill} onEdit={undefined} />
        ))}
      </ul>
    </div>
  )
}

const listNames = (providers: ReadonlyArray<AgentProvider>): string => {
  const names = providers.map((provider) =>
    provider === ADDED_PROVIDER ? "the agents you added" : PROVIDER_NAMES[provider],
  )
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

/** Which agents have it. */
export const sharing = (skill: Skill): string => {
  if (!skill.enabled) {
    return skill.keptBy.length === 0
      ? "Off"
      : `Off. ${listNames(skill.keptBy)} still ${skill.keptBy.length === 1 ? "reads" : "read"} it.`
  }
  const others = AgentProvider.literals.filter((provider) => !skill.nativeTo.includes(provider))
  if (others.length === 0) return `Every agent reads it itself.`
  if (skill.nativeTo.length === 0) return `Humanity gives it to ${listNames(others)}.`
  return `${listNames(skill.nativeTo)} ${skill.nativeTo.length === 1 ? "reads" : "read"} it itself; Humanity gives it to ${listNames(others)}.`
}

function SkillRow({
  skill,
  onEdit,
}: {
  readonly skill: Skill
  readonly onEdit: (() => void) | undefined
}) {
  const remove = useAtomSet(removeSkillAtom, { mode: "promiseExit" })
  const turn = useAction(setSkillEnabledAtom)
  return (
    <Item asChild className={LIST_ROW}>
      <li>
        <ItemMedia variant="icon">
          <Sparkles className="text-muted-foreground" aria-hidden="true" />
        </ItemMedia>
        <ItemContent className="min-w-0 gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className={cn("font-medium", !skill.enabled && "text-muted-foreground")}>
              {skill.name}
            </span>
            {skill.invocation.startsWith("/") && (
              <Badge asChild variant="secondary" className={cn(TAG, "font-mono")}>
                <code>{skill.invocation}</code>
              </Badge>
            )}
          </span>
          <span className="line-clamp-2 text-xs text-muted-foreground">
            {skill.description === "" ? "No description." : skill.description}
          </span>
          <span className="text-xs text-muted-foreground">{sharing(skill)}</span>
          {turn.error !== undefined && (
            <ErrorNote title="The skill was not changed" message={turn.error} />
          )}
        </ItemContent>
        <ItemActions className="gap-1">
          {onEdit !== undefined && (
            <>
              <Hint label="Edit">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${skill.name}`}
                  onClick={onEdit}
                >
                  <Pencil />
                </Button>
              </Hint>
              <ConfirmRemove
                label={`Remove ${skill.name}`}
                title={`Remove “${skill.name}”?`}
                description="Its files are deleted."
                onConfirm={async () => {
                  const exit = await remove({ payload: { name: skill.name }, reactivityKeys })
                  return failureMessage(exit)
                }}
              />
            </>
          )}
          <Switch
            aria-label={skill.name}
            checked={skill.enabled}
            disabled={turn.pending}
            onCheckedChange={(enabled) =>
              void turn.run({ payload: { name: skill.name, enabled }, reactivityKeys })
            }
          />
        </ItemActions>
      </li>
    </Item>
  )
}

function SkillEditor({
  skill,
  onDone,
}: {
  readonly skill: Skill | undefined
  readonly onDone: () => void
}) {
  const { run: save, error, setError, pending: saving } = useAction(saveSkillAtom)
  const [name, setName] = useState(skill?.name ?? "")
  const [description, setDescription] = useState(skill?.description ?? "")
  const [instructions, setInstructions] = useState(skill?.instructions ?? "")
  const ids = useId()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const checked = checkSkill({ name, description, instructions })
    if ("error" in checked) {
      setError(checked.error)
      return
    }
    const exit = await save({
      payload: { previousName: skill?.name ?? null, skill: checked.ok },
      reactivityKeys,
    })
    if (Exit.isSuccess(exit)) onDone()
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className={FORM}
      aria-label={skill === undefined ? "New skill" : `Edit ${skill.name}`}
    >
      <LabeledField
        label="Name"
        htmlFor={`${ids}-name`}
        hint={`Start a message with /humanity:${skillSlug(name) || "<name>"} to use it.`}
      >
        <Input
          id={`${ids}-name`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => setName((current) => skillSlug(current))}
          placeholder="review-sql"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
        />
      </LabeledField>
      <LabeledField
        label="Description"
        htmlFor={`${ids}-description`}
        hint="What it does and when to use it."
      >
        <Input
          id={`${ids}-description`}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Reviews SQL queries for missing indexes. Use when a change touches SQL."
          autoComplete="off"
        />
      </LabeledField>
      <LabeledField label="Instructions" htmlFor={`${ids}-instructions`} hint="Markdown.">
        <Textarea
          id={`${ids}-instructions`}
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          placeholder={INSTRUCTIONS_PLACEHOLDER}
          className="max-h-96 min-h-48 font-mono text-xs md:text-xs"
        />
      </LabeledField>
      {error !== undefined && <ErrorNote title="The skill was not saved" message={error} />}
      <div className="flex justify-end gap-1">
        <Button type="button" variant="muted" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving}>
          {skill === undefined ? "Add skill" : "Save"}
        </Button>
      </div>
    </form>
  )
}
