import { cn } from "cn"
import { Hint } from "@/components/Hint"
import { slideSelection } from "@/lib/slideSelection"
import type { ReactNode } from "react"

export interface Pill<T extends string> {
  readonly value: T
  readonly label: string
  readonly hint?: string | undefined
  readonly title?: string | undefined
  readonly icon?: ReactNode
}

/** One choice of a few, on a tray. Focus stays where it was, so typing goes on. */
export function Pills<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  readonly label: string
  readonly options: ReadonlyArray<Pill<T>>
  readonly value: T | undefined
  readonly onChange: (value: T) => void
  readonly className?: string
}) {
  return (
    <div
      ref={slideSelection}
      role="group"
      aria-label={label}
      className={cn("isolate flex gap-0.5", className)}
      onKeyDown={(event) => {
        // Else the list around it runs its highlighted row.
        if (event.key === "Enter") event.stopPropagation()
      }}
    >
      {options.map((option) => (
        <Hint key={option.value} label={option.title}>
          <button
            type="button"
            aria-pressed={option.value === value}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-2sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
              option.value === value &&
                "slide-pill text-foreground [--slide-pill:color-mix(in_oklab,var(--foreground)_10%,transparent)]",
            )}
          >
            {option.icon !== undefined && (
              <span aria-hidden className="flex shrink-0">
                {option.icon}
              </span>
            )}
            <span
              className={cn(
                option.icon !== undefined && option.value !== value && "max-sm:sr-only",
              )}
            >
              {option.label}
            </span>
            {option.hint !== undefined && (
              <span aria-hidden className="font-mono text-xs text-muted-foreground">
                {option.hint}
              </span>
            )}
          </button>
        </Hint>
      ))}
    </div>
  )
}
