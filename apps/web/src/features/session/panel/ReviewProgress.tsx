import { cn } from "cn"

const MAX_PIXELS = 12

export const filledPixels = (viewed: number, total: number, pixels: number): number => {
  if (viewed <= 0 || total <= 0) return 0
  if (viewed >= total) return pixels
  return Math.min(pixels - 1, Math.max(1, Math.round((viewed / total) * pixels)))
}

export function ReviewProgress({
  viewed,
  total,
}: {
  readonly viewed: number
  readonly total: number
}) {
  const pixels = Math.min(MAX_PIXELS, total)
  const filled = filledPixels(viewed, total, pixels)
  return (
    <div className="flex min-w-0 items-center gap-2.5 text-xs text-muted-foreground">
      <span aria-hidden className="flex shrink-0 gap-[3px]">
        {Array.from({ length: pixels }, (_, index) => (
          <span
            key={index}
            className={cn(
              "size-2 transition-colors duration-300 motion-reduce:transition-none",
              index < filled ? "bg-success" : "bg-muted-foreground/25",
            )}
          />
        ))}
      </span>
      <span className="truncate tabular-nums">
        {viewed} of {total} viewed
      </span>
    </div>
  )
}
