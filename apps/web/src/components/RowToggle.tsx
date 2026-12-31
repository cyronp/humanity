import { cn } from "cn"
import type { ReactNode } from "react"
import { Hint } from "@/components/Hint"
import { Toggle } from "@/components/ui/toggle"

export function RowToggle({
  label,
  name,
  pressed,
  disabled = false,
  onToggle,
  className,
  children,
}: {
  readonly label: string
  /** What the row is about, for screen readers. */
  readonly name?: string
  readonly pressed: boolean
  readonly disabled?: boolean
  readonly onToggle: () => void
  readonly className?: string
  readonly children: ReactNode
}) {
  return (
    <Hint label={label}>
      <Toggle
        aria-label={name === undefined ? label : `${label}: ${name}`}
        pressed={pressed}
        onPressedChange={() => {
          if (!disabled) onToggle()
        }}
        aria-disabled={disabled}
        onClick={(event) => event.stopPropagation()}
        onPointerUp={(event) => event.stopPropagation()}
        className={cn(
          "pointer-events-auto size-6 min-w-0 shrink-0 rounded-sm px-0 text-muted-foreground/60 transition-colors hover:bg-background hover:text-foreground aria-disabled:opacity-40 aria-pressed:bg-transparent aria-pressed:text-foreground aria-pressed:hover:bg-background data-[state=on]:bg-transparent data-[state=on]:hover:bg-background",
          className,
        )}
      >
        {children}
      </Toggle>
    </Hint>
  )
}
