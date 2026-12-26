import { useAtomValue } from "@effect/atom-react"
import { type Autonomy, newThreadAutonomy } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { FilePen, Hand, type LucideIcon, Map, Zap } from "lucide-react"
import { useRef, useState } from "react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { COMMAND_SURFACE } from "@/components/ui/command"
import { InputGroupButton } from "@/components/ui/input-group"
import { InlineError } from "@/components/InlineError"
import { PinDefaultButton } from "@/components/PinDefaultButton"
import { COMPOSER_MENU_GAP, gapAboveComposer } from "@/features/chat/composerMenu"
import { NARROW_HIDDEN } from "@/features/chat/ComposerShelf"
import { usePinnedDefaults } from "@/features/home/pinnedDefaults"
import { projectsAtom } from "@/features/projects/atoms"
import { shortcutLabel } from "@/lib/shortcuts"
import { useReturnFocus } from "@/lib/useReturnFocus"
import { useShortcut } from "@/lib/useShortcut"

interface AutonomyOption {
  readonly value: Autonomy
  readonly label: string
  readonly description: string
  readonly icon: LucideIcon
}

const ASK: AutonomyOption = {
  value: "ask",
  label: "Ask me",
  description: "Asks before file changes and commands.",
  icon: Hand,
}

const AUTO: AutonomyOption = {
  value: "auto",
  label: "Auto mode",
  description: "Runs everything without asking.",
  icon: Zap,
}

export const PLAN_ICON = Map

export const AUTONOMY_OPTIONS: ReadonlyArray<AutonomyOption> = [
  {
    value: "plan",
    label: "Plan first",
    description: "Shows you a plan before it changes files. Commands still ask.",
    icon: PLAN_ICON,
  },
  ASK,
  {
    value: "accept_edits",
    label: "Accept edits",
    description: "Applies file changes without asking. Commands still ask.",
    icon: FilePen,
  },
  AUTO,
]

const STARTING_OPTIONS = AUTONOMY_OPTIONS.filter((option) => option.value !== "plan")

const findOption = (value: string): AutonomyOption | undefined =>
  AUTONOMY_OPTIONS.find((option) => option.value === value)

export function AutonomyPicker({
  value,
  projectId,
  onChange,
  disabled = false,
  starting = false,
}: {
  readonly value: Autonomy
  readonly projectId: string | undefined
  readonly onChange: (autonomy: Autonomy) => void
  readonly disabled?: boolean
  readonly starting?: boolean
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [gap, setGap] = useState(COMPOSER_MENU_GAP)
  const { remember, onCloseAutoFocus } = useReturnFocus()
  const pins = usePinnedDefaults()
  const projects = useAtomValue(projectsAtom)
  const project = AsyncResult.isSuccess(projects)
    ? projects.value.find((candidate) => candidate.id === projectId)
    : undefined
  const usual = newThreadAutonomy(project, pins.pinned)
  const tone = pins.ready && value !== usual ? value : undefined
  const current = findOption(value) ?? AUTO
  const Icon = current.icon
  const change = (next: boolean) => {
    if (next) setGap(gapAboveComposer(trigger.current))
    setOpen(next)
  }
  useShortcut(
    "composer.permissions",
    disabled
      ? undefined
      : () => {
          if (!open) remember()
          change(!open)
        },
  )
  const named = `${current.label} (${shortcutLabel("composer.permissions")})`
  return (
    <DropdownMenu open={open} onOpenChange={change}>
      <DropdownMenuTrigger asChild disabled={disabled} ref={trigger}>
        <InputGroupButton
          variant="muted"
          size="sm"
          className={cn(
            tone !== undefined && tone !== "auto" && "text-foreground",
            tone === "auto" && "text-purple-600 hover:text-purple-700 dark:text-purple-400",
          )}
          aria-label={starting ? `Start in: ${current.label}` : `Autonomy: ${current.label}`}
          title={
            starting
              ? `Start in ${named}`
              : tone === undefined
                ? named
                : `${named}: not this project's usual`
          }
        >
          <Icon />
          <span className={cn("text-2sm", NARROW_HIDDEN)}>{current.label}</span>
        </InputGroupButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        sideOffset={gap}
        collisionPadding={8}
        className={cn("w-84", COMMAND_SURFACE)}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => {
            const option = findOption(next)
            if (option !== undefined) onChange(option.value)
          }}
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel className="px-3.75 pt-2 pb-2 text-2sm text-foreground">
              {starting ? "Permissions while it works" : "Permissions"}
            </DropdownMenuLabel>
            <div className="well p-1 smooth-20">
              {(starting ? STARTING_OPTIONS : AUTONOMY_OPTIONS).map((option) => (
                <DropdownMenuRadioItem
                  key={option.value}
                  value={option.value}
                  className="items-start gap-2.5 rounded-xl px-2.5"
                >
                  <option.icon className="mt-0.5" />
                  <span className="flex flex-1 flex-col gap-0.5">
                    <span>{option.label}</span>
                    <span className="text-xs text-muted-foreground">{option.description}</span>
                  </span>
                  {!starting && (
                    <PinDefaultButton
                      label={option.label}
                      pinned={pins.pinned.autonomy === option.value}
                      disabled={!pins.ready}
                      onToggle={() => void pins.toggle("autonomy", option.value)}
                    />
                  )}
                </DropdownMenuRadioItem>
              ))}
            </div>
          </DropdownMenuGroup>
        </DropdownMenuRadioGroup>
        {pins.error !== undefined && (
          <InlineError className="px-3.75 pt-2 pb-1.5">
            The default was not changed: {pins.error}
          </InlineError>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
