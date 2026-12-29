import { cn } from "cn"
import { type ReactNode, useId } from "react"
import { CommitInput } from "@/components/CommitInput"
import { NumberInput } from "@/components/ui/number-input"
import { Switch } from "@/components/ui/switch"
import { SettingsCard, SettingsRow } from "./SettingsLayout.tsx"

export function SwitchSetting({
  label,
  detail,
  checked,
  onCheckedChange,
  disabled,
  before,
}: {
  readonly label: string
  readonly detail?: ReactNode
  readonly checked: boolean
  readonly onCheckedChange: (checked: boolean) => void
  readonly disabled?: boolean
  readonly before?: ReactNode
}) {
  const labelId = useId()
  const control = (
    <Switch
      aria-labelledby={labelId}
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
    />
  )
  return (
    <SettingsRow label={label} labelId={labelId} detail={detail}>
      {before === undefined ? (
        control
      ) : (
        <div className="flex items-center gap-2">
          {before}
          {control}
        </div>
      )}
    </SettingsRow>
  )
}

/** A switch on a card, under a picture of what it adds. The picture greys out while it is off. */
export function SwitchCard({
  label,
  detail,
  picture,
  note,
  checked,
  disabled = false,
  onCheckedChange,
}: {
  readonly label: string
  readonly detail: ReactNode
  readonly picture: ReactNode
  readonly note?: ReactNode
  readonly checked: boolean
  readonly disabled?: boolean
  readonly onCheckedChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <SettingsCard
      label={label}
      className="flex cursor-default flex-col border p-1 transition-colors smooth-16 hover:border-foreground/20"
    >
      <span
        className={cn(
          "block bg-foreground/4 transition-[opacity,filter] smooth-12",
          !checked && "opacity-55 grayscale",
        )}
      >
        {picture}
      </span>
      <span className="flex flex-1 items-start gap-3 px-2.5 pt-2.5 pb-2">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 self-stretch">
          <span id={`${id}-label`} className="text-sm leading-5 font-medium">
            {label}
          </span>
          <span id={`${id}-detail`} className="flex flex-1 flex-col text-2sm text-muted-foreground">
            {detail}
            {note !== undefined && <span className="mt-auto pt-1.5">{note}</span>}
          </span>
        </span>
        <Switch
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-detail`}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onCheckedChange}
          className="mt-0.5"
        />
      </span>
    </SettingsCard>
  )
}

export function NumberSetting({
  label,
  detail,
  value,
  bounds,
  step = 1,
  onChange,
}: {
  readonly label: string
  readonly detail: string
  readonly value: number
  readonly bounds: { readonly min: number; readonly max: number }
  readonly step?: number
  readonly onChange: (value: number) => void
}) {
  const labelId = useId()
  return (
    <SettingsRow label={label} labelId={labelId} detail={detail}>
      <NumberInput
        aria-labelledby={labelId}
        className="w-36"
        value={value}
        min={bounds.min}
        max={bounds.max}
        step={step}
        onChange={onChange}
      />
    </SettingsRow>
  )
}

export function FontFamilySetting({
  detail,
  value,
  onChange,
}: {
  readonly detail: string
  readonly value: string | null
  readonly onChange: (fontFamily: string | null) => void
}) {
  const labelId = useId()
  return (
    <SettingsRow label="Font" labelId={labelId} detail={detail}>
      <CommitInput
        aria-labelledby={labelId}
        className="w-56"
        placeholder="JetBrains Mono"
        value={value ?? ""}
        onCommit={(next) => {
          if (next !== (value ?? "")) onChange(next === "" ? null : next)
        }}
      />
    </SettingsRow>
  )
}
