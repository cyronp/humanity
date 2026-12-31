import { cn } from "cn"
import { Check } from "lucide-react"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"
import { type ReactNode, useId } from "react"

export interface PictureOption<Value extends string> {
  readonly value: Value
  readonly label: string
  readonly tag?: string | undefined
  readonly detail?: string
  readonly picture: ReactNode
}

/** One of a few, each shown as a picture of what it does. */
export function PictureChoice<Value extends string>({
  labelledBy,
  options,
  value,
  onChange,
  disabled = false,
}: {
  readonly labelledBy: string
  readonly options: ReadonlyArray<PictureOption<Value>>
  readonly value: Value
  readonly onChange: (value: Value) => void
  readonly disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="@container">
      <ToggleGroupPrimitive.Root
        type="single"
        aria-labelledby={labelledBy}
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          const option = options.find((candidate) => candidate.value === next)
          if (option !== undefined) onChange(option.value)
        }}
        className={cn(
          "grid gap-3",
          options.length >= 4
            ? "@md:grid-cols-2 @4xl:grid-cols-4"
            : options.length === 3
              ? "@md:grid-cols-3"
              : "@md:grid-cols-2",
        )}
      >
        {options.map(({ value: option, label, tag, detail, picture }) => (
          <ToggleGroupPrimitive.Item
            key={option}
            value={option}
            aria-labelledby={`${id}-${option}`}
            aria-describedby={detail === undefined ? undefined : `${id}-${option}-detail`}
            className={cn(
              "group/choice flex min-w-0 cursor-default flex-col border p-1 text-left transition-colors outline-none smooth-16",
              "hover:border-foreground/20 focus-visible:ring-3 focus-visible:ring-ring/50",
              "data-[state=on]:border-primary/60 data-[state=on]:bg-primary/5",
            )}
          >
            <span className="block w-full bg-foreground/4 smooth-12">{picture}</span>
            <span className="flex w-full items-start gap-3 px-2.5 pt-2.5 pb-2">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span id={`${id}-${option}`} className="text-sm leading-5 font-medium">
                  {label}
                  {tag !== undefined && (
                    <span className="font-normal text-muted-foreground"> · {tag}</span>
                  )}
                </span>
                {detail !== undefined && (
                  <span
                    id={`${id}-${option}-detail`}
                    className="text-2sm text-pretty text-muted-foreground"
                  >
                    {detail}
                  </span>
                )}
              </span>
              <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-foreground/20 group-data-[state=on]/choice:border-primary group-data-[state=on]/choice:bg-primary group-data-[state=on]/choice:text-primary-foreground">
                <Check
                  aria-hidden
                  className="size-2.5 opacity-0 group-data-[state=on]/choice:opacity-100"
                  strokeWidth={3}
                />
              </span>
            </span>
          </ToggleGroupPrimitive.Item>
        ))}
      </ToggleGroupPrimitive.Root>
    </div>
  )
}
