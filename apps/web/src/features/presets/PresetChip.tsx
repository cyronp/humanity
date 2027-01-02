import type { Preset } from "@humanity/contracts"
import { X } from "lucide-react"
import { Hint } from "@/components/Hint"
import { InputGroupButton } from "@/components/ui/input-group"
import { PresetIcon } from "./PresetIcon.tsx"
import { presetContents } from "./presets.ts"

/** The preset a new thread starts with, in its message box. */
export function PresetChip({
  preset,
  onRemove,
  disabled,
}: {
  readonly preset: Preset
  readonly onRemove: () => void
  readonly disabled: boolean
}) {
  return (
    <div
      role="group"
      aria-label={`Preset: ${preset.name}`}
      className="flex h-7 min-w-0 items-center rounded-full bg-foreground/8 pr-0.5 pl-2.5 text-2sm"
    >
      <Hint label={presetContents(preset)}>
        <span className="flex min-w-0 items-center gap-1.5">
          <PresetIcon name={preset.icon} className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="max-w-36 truncate">{preset.name}</span>
        </span>
      </Hint>
      <InputGroupButton
        variant="muted"
        size="icon-xs"
        className="rounded-full"
        aria-label={`Start without ${preset.name}`}
        onClick={onRemove}
        disabled={disabled}
      >
        <X />
      </InputGroupButton>
    </div>
  )
}
