import * as React from "react"
import { cn } from "cn"
import { Slider as SliderPrimitive } from "radix-ui"

function StopSlider({
  className,
  value,
  stops,
  valueText,
  fillClassName = "bg-send",
  onValueChange,
  onValueCommit,
  "aria-label": label,
  ...props
}: Omit<
  React.ComponentProps<typeof SliderPrimitive.Root>,
  "value" | "defaultValue" | "min" | "max" | "step" | "onValueChange" | "onValueCommit"
> & {
  value: number
  stops: number
  valueText: string
  fillClassName?: string
  onValueChange: (value: number) => void
  onValueCommit: (value: number) => void
}) {
  const last = stops - 1
  const [openedAt] = React.useState(value)
  const [moved, setMoved] = React.useState(false)
  if (!moved && value !== openedAt) setMoved(true)
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      min={0}
      max={last}
      step={1}
      value={[value]}
      onValueChange={([next = 0]) => onValueChange(next)}
      onValueCommit={([next = 0]) => onValueCommit(next)}
      className={cn(
        "relative flex h-7 w-full cursor-pointer touch-none items-center select-none data-disabled:pointer-events-none data-disabled:opacity-50",
        moved &&
          "[&>span:has([role=slider])]:transition-[left] motion-reduce:[&>span:has([role=slider])]:transition-none",
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="absolute inset-0 rounded-full bg-foreground/10"
      >
        <span
          data-slot="slider-fill"
          style={{ width: `calc(1.75rem + (100% - 1.75rem) * ${value / last})` }}
          className={cn(
            "absolute inset-y-0 left-0 rounded-full transition-[width,opacity,background-color] motion-reduce:transition-none",
            fillClassName,
            value === 0 && "opacity-0",
          )}
        />
        <span className="absolute inset-x-3.5 inset-y-0">
          {Array.from({ length: stops }, (_, stop) => (
            <span
              key={stop}
              data-slot="slider-stop"
              style={{ left: `${(stop / last) * 100}%` }}
              className={cn(
                "absolute top-1/2 size-1 -translate-1/2 rounded-full transition-colors",
                stop < value ? "bg-white/70" : "bg-foreground/35",
              )}
            />
          ))}
        </span>
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        data-slot="slider-thumb"
        aria-label={label}
        aria-valuetext={valueText}
        className="block size-7 rounded-full p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="block size-full rounded-full bg-white shadow-sm" />
      </SliderPrimitive.Thumb>
    </SliderPrimitive.Root>
  )
}

export { StopSlider }
