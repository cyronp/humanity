import { ChevronDown } from "lucide-react"
import type { ReactNode } from "react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

/** A word of a sentence that opens a menu, so a setting reads as part of what it says. */
export function InlineMenu({
  label,
  text,
  children,
}: {
  readonly label: string
  readonly text: string
  readonly children: ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${label}: ${text}`}
        className="inline-flex max-w-full items-center gap-0.5 rounded-sm align-bottom text-foreground underline decoration-border underline-offset-4 transition-colors outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:decoration-foreground"
      >
        <span className="truncate">{text}</span>
        <ChevronDown aria-hidden className="size-3 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function InlineChoice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  readonly label: string
  readonly value: T
  readonly options: ReadonlyArray<{ readonly value: T; readonly label: string }>
  readonly onChange: (value: T) => void
}) {
  return (
    <InlineMenu label={label} text={options.find((each) => each.value === value)?.label ?? ""}>
      <DropdownMenuRadioGroup value={value}>
        {options.map((option) => (
          <DropdownMenuRadioItem
            key={option.value}
            value={option.value}
            onSelect={() => onChange(option.value)}
          >
            {option.label}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </InlineMenu>
  )
}
