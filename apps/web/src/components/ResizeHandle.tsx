import { cn } from "cn"
import { type KeyboardEvent, type PointerEvent, useRef } from "react"
import { clampWidth, dragWidth, isVerticalEdge, KEYBOARD_STEP, type ResizeEdge } from "@/lib/resize"

const KEYS: Readonly<Record<ResizeEdge, { readonly grow: string; readonly shrink: string }>> = {
  start: { grow: "ArrowLeft", shrink: "ArrowRight" },
  end: { grow: "ArrowRight", shrink: "ArrowLeft" },
  top: { grow: "ArrowUp", shrink: "ArrowDown" },
}

const DOTS = ["first", "second", "third"] as const

export function ResizeGrip({
  vertical = false,
  className,
}: {
  readonly vertical?: boolean
  readonly className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 m-auto flex items-center justify-center gap-0.5 rounded-full bg-selected text-foreground/80 opacity-0 transition-opacity",
        "group-hover/resize:opacity-100 group-focus-visible/resize:bg-ring group-focus-visible/resize:text-background group-focus-visible/resize:opacity-100 group-active/resize:opacity-100",
        vertical ? "h-1 w-6" : "h-6 w-1 flex-col",
        className,
      )}
    >
      {DOTS.map((dot) => (
        <span key={dot} className="size-0.5 rounded-full bg-current" />
      ))}
    </span>
  )
}

export function ResizeHandle({
  edge,
  label,
  value,
  min,
  max,
  measure,
  onResize,
  onReset,
  onSettle,
  className,
}: {
  readonly edge: ResizeEdge
  readonly label: string
  readonly value?: number | undefined
  readonly min: number
  readonly max: () => number
  readonly measure: () => number
  readonly onResize: (size: number) => void
  readonly onReset: () => void
  readonly onSettle?: ((size: number) => void) | undefined
  readonly className?: string
}) {
  const vertical = isVerticalEdge(edge)
  const drag = useRef<{ readonly at: number; readonly size: number; readonly max: number }>(null)
  const dragged = useRef<number>(null)
  const pointerAt = (event: PointerEvent<HTMLDivElement>) =>
    vertical ? event.clientY : event.clientX

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { at: pointerAt(event), size: measure(), max: max() }
    document.documentElement.dataset.resizing = vertical ? "row" : "column"
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    if (start === null) return
    const size = dragWidth(start.size, pointerAt(event) - start.at, edge, min, start.max)
    dragged.current = size
    onResize(size)
  }

  const stop = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current === null) return
    drag.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    delete document.documentElement.dataset.resizing
    if (dragged.current !== null) onSettle?.(dragged.current)
    dragged.current = null
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { grow, shrink } = KEYS[edge]
    const size = measure()
    const next =
      event.key === grow
        ? size + KEYBOARD_STEP
        : event.key === shrink
          ? size - KEYBOARD_STEP
          : event.key === "Home"
            ? min
            : event.key === "End"
              ? max()
              : null
    if (next === null) {
      if (event.key === "Enter") onReset()
      return
    }
    event.preventDefault()
    const resized = clampWidth(next, min, max())
    onResize(resized)
    onSettle?.(resized)
  }

  return (
    <div
      role="separator"
      aria-orientation={vertical ? "horizontal" : "vertical"}
      aria-label={label}
      aria-valuemin={min}
      aria-valuenow={value}
      tabIndex={0}
      title={`${label}. Double-click to reset.`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className={cn(
        "group/resize absolute z-20 touch-none outline-none [app-region:no-drag]",
        vertical ? "inset-x-0 -top-0.5 h-2 cursor-row-resize" : "inset-y-0 w-2 cursor-col-resize",
        edge === "end" && "-right-1.5",
        edge === "start" && "-left-0.5",
        className,
      )}
    >
      <ResizeGrip vertical={vertical} />
    </div>
  )
}
