import { useAtomValue } from "@effect/atom-react"
import {
  DEFAULT_PRESET_ICON,
  MAX_PRESET_DESCRIPTION,
  MAX_PRESET_INSTRUCTIONS,
  MAX_PRESET_NAME,
  MAX_PRESET_SERVERS,
  MAX_PRESET_SKILLS,
  type Preset,
  PRESET_ICONS,
  type PresetIcon as PresetIconName,
  type PresetSkill,
  type PresetSkillUse,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { Plus, X } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { InlineError } from "@/components/InlineError"
import { InlineChoice } from "@/components/InlineMenu"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  MENU_SURFACE,
  MenuDivider,
} from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { menuScore } from "@/features/extensions/prompt"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { presetChoicesAtom, savePresetAtom } from "./atoms.ts"
import { PresetIcon } from "./PresetIcon.tsx"
import { type Choice, type Choices, PRESET_ICON } from "./presets.ts"

const USES: ReadonlyArray<{ readonly value: PresetSkillUse; readonly label: string }> = [
  { value: "first", label: "Read first" },
  { value: "optional", label: "Optional" },
]

const emptyNote = ({ complete, failed }: Choices, none: string): string =>
  failed ? "Could not load them all." : complete ? none : "Loading…"

const FIELD =
  "field-sizing-content w-full resize-none bg-transparent outline-none placeholder:text-muted-foreground/70"

export function PresetCard({
  preset,
  onDone,
  className,
}: {
  readonly preset: Preset | undefined
  readonly onDone: () => void
  readonly className?: string
}) {
  const choices = useAtomValue(presetChoicesAtom)
  const [name, setName] = useState(preset?.name ?? "")
  const [icon, setIcon] = useState(preset?.icon ?? DEFAULT_PRESET_ICON)
  const [description, setDescription] = useState(preset?.description ?? "")
  const [skills, setSkills] = useState<ReadonlyArray<PresetSkill>>(preset?.skills ?? [])
  const [servers, setServers] = useState<ReadonlyArray<string>>(preset?.mcpServers ?? [])
  const [instructions, setInstructions] = useState(preset?.instructions ?? "")
  const [problem, setProblem] = useState<string>()
  const save = useAction(savePresetAtom)

  const submit = async () => {
    if (name.trim() === "") return setProblem("Name the preset.")
    if (skills.length === 0 && servers.length === 0 && instructions.trim() === "") {
      return setProblem("Add a skill, an MCP server or instructions.")
    }
    setProblem(undefined)
    const exit = await save.run({
      payload: {
        preset: {
          ...(preset === undefined ? {} : { id: preset.id }),
          name: name.trim(),
          icon,
          description: description.trim(),
          skills,
          mcpServers: servers,
          instructions: instructions.trim(),
        },
      },
      reactivityKeys: [keys.presets],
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
  const isMissing = (known: ReadonlyArray<Choice>, each: string) =>
    choices.complete && !known.some((choice) => choice.name === each)
  const error = problem ?? save.error

  return (
    <section
      aria-label={preset === undefined ? "New preset" : `Edit “${preset.name}”`}
      onKeyDown={onKeyDown}
      className={className}
    >
      <div className="flex min-w-0 flex-col gap-4 border px-4 py-3.5 smooth-16">
        <div className="flex min-w-0 items-start gap-2">
          <IconPicker value={icon} onChange={setIcon} />
          <div className="flex min-w-0 flex-1 flex-col">
            <input
              autoFocus
              aria-label="Name"
              placeholder="Name"
              maxLength={MAX_PRESET_NAME}
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                setProblem(undefined)
              }}
              className="w-full bg-transparent text-sm leading-6 font-medium outline-none placeholder:text-muted-foreground/70"
            />
            <input
              aria-label="What it is for"
              placeholder="What it is for"
              maxLength={MAX_PRESET_DESCRIPTION}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className="w-full bg-transparent text-2sm leading-5 outline-none placeholder:text-muted-foreground/70"
            />
          </div>
        </div>
        <Part
          title="Skills"
          add={
            <AddPicker
              label="Add a skill"
              empty={emptyNote(choices, "No other skills.")}
              choices={choices.skills.filter(
                (choice) => !skills.some((skill) => skill.name === choice.name),
              )}
              disabled={skills.length >= MAX_PRESET_SKILLS}
              onPick={(picked) => {
                setSkills((current) => [...current, { name: picked, use: "first" }])
                setProblem(undefined)
              }}
            />
          }
        >
          {skills.map((skill) => (
            <Item
              key={skill.name}
              name={skill.name}
              missing={isMissing(choices.skills, skill.name)}
              onRemove={() =>
                setSkills((current) => current.filter((each) => each.name !== skill.name))
              }
            >
              <InlineChoice
                label={`When to read ${skill.name}`}
                value={skill.use}
                options={USES}
                onChange={(use) =>
                  setSkills((current) =>
                    current.map((each) => (each.name === skill.name ? { ...each, use } : each)),
                  )
                }
              />
            </Item>
          ))}
        </Part>
        <Part
          title="MCP servers"
          add={
            <AddPicker
              label="Add an MCP server"
              empty={emptyNote(choices, "No other MCP servers.")}
              choices={choices.servers.filter((choice) => !servers.includes(choice.name))}
              disabled={servers.length >= MAX_PRESET_SERVERS}
              onPick={(picked) => {
                setServers((current) => [...current, picked])
                setProblem(undefined)
              }}
            />
          }
        >
          {servers.map((server) => (
            <Item
              key={server}
              name={server}
              missing={isMissing(choices.servers, server)}
              onRemove={() => setServers((current) => current.filter((each) => each !== server))}
            />
          ))}
        </Part>
        <Part title="Instructions">
          <textarea
            aria-label="Instructions"
            rows={2}
            maxLength={MAX_PRESET_INSTRUCTIONS}
            placeholder="What the agent should know or do in this kind of work"
            value={instructions}
            onChange={(event) => {
              setInstructions(event.target.value)
              setProblem(undefined)
            }}
            className={cn(FIELD, "max-h-80 text-2sm leading-5")}
          />
        </Part>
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

function Part({
  title,
  add,
  children,
}: {
  readonly title: string
  readonly add?: ReactNode
  readonly children: ReactNode
}) {
  return (
    <div role="group" aria-label={title} className="flex min-w-0 flex-col gap-1">
      <div className="flex h-6 items-center justify-between gap-2">
        <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
        {add}
      </div>
      {children}
    </div>
  )
}

function Item({
  name,
  missing,
  onRemove,
  children,
}: {
  readonly name: string
  readonly missing: boolean
  readonly onRemove: () => void
  readonly children?: ReactNode
}) {
  return (
    <div className="flex min-h-7 min-w-0 items-center gap-2 text-2sm">
      <span className={cn("min-w-0 truncate", missing && "text-muted-foreground line-through")}>
        {name}
      </span>
      {missing && <span className="shrink-0 text-xs text-warning">Missing</span>}
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {children}
        <IconButton
          variant="ghost"
          size="icon-xs"
          label={`Remove ${name}`}
          tooltip="Remove"
          onClick={onRemove}
        >
          <X />
        </IconButton>
      </span>
    </div>
  )
}

const filter = (value: string, search: string, keywords?: ReadonlyArray<string>) =>
  menuScore(value, keywords ?? [], search)

function AddPicker({
  label,
  empty,
  choices,
  disabled,
  onPick,
}: {
  readonly label: string
  readonly empty: string
  readonly choices: ReadonlyArray<Choice>
  readonly disabled: boolean
  readonly onPick: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <Button size="xs" variant="muted" aria-label={label} className="-mr-1.5">
          <Plus />
          Add
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className={cn("w-88 max-w-[calc(100vw-2rem)]", MENU_SURFACE)}>
        <Command filter={filter}>
          <CommandInput placeholder="Search…" aria-label={label} />
          <MenuDivider />
          <CommandList well={false} className="max-h-64">
            <CommandEmpty>{choices.length === 0 ? empty : "Nothing matches."}</CommandEmpty>
            {choices.map((choice) => (
              <CommandItem
                key={choice.name}
                value={choice.name}
                keywords={[choice.detail]}
                onSelect={() => {
                  setOpen(false)
                  onPick(choice.name)
                }}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate">{choice.name}</span>
                  {choice.detail !== "" && (
                    <span className="line-clamp-2 text-xs text-muted-foreground">
                      {choice.detail}
                    </span>
                  )}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function IconPicker({
  value,
  onChange,
}: {
  readonly value: PresetIconName
  readonly onChange: (icon: PresetIconName) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={`Icon: ${PRESET_ICON[value].label}`}
          className="mt-1 -ml-1"
        >
          <PresetIcon name={value} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="grid w-auto grid-cols-8 gap-1 p-1.5">
        {PRESET_ICONS.map((icon) => (
          <Button
            key={icon}
            variant="ghost"
            size="icon-sm"
            aria-label={PRESET_ICON[icon].label}
            aria-pressed={icon === value}
            className="aria-pressed:bg-foreground/10"
            onClick={() => {
              setOpen(false)
              onChange(icon)
            }}
          >
            <PresetIcon name={icon} />
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  )
}
