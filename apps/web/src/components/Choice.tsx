import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export interface ChoiceOption<T extends string> {
  readonly value: T
  readonly label: string
}

export function Choice<T extends string>({
  id,
  label,
  options,
  value,
  onChange,
  disabled,
  className,
}: {
  readonly id?: string
  /** The name read aloud. Leave it out when a label points at the id. */
  readonly label?: string
  readonly options: ReadonlyArray<ChoiceOption<T>>
  readonly value: T
  readonly onChange: (value: T) => void
  readonly disabled?: boolean
  readonly className?: string
}) {
  return (
    <Select
      value={value}
      {...(disabled === undefined ? {} : { disabled })}
      onValueChange={(next) => {
        const option = options.find((each) => each.value === next)
        if (option !== undefined) onChange(option.value)
      }}
    >
      <SelectTrigger id={id} aria-label={label} className={className ?? "max-w-full"}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
