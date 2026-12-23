import type { SVGProps } from "react"
import { cn } from "cn"

const STEP_MS = 110
const SIDE = 4
const PITCH = 5

const TRAIL: ReadonlyArray<readonly [column: number, row: number]> = [
  [0, 0],
  [1, 0],
  [2, 0],
  [2, 1],
  [2, 2],
  [1, 2],
  [0, 2],
  [0, 1],
]

export function PixelLoader({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 14 14"
      fill="currentColor"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={cn("size-3.5 shrink-0", className)}
      {...props}
    >
      {TRAIL.map(([column, row], index) => (
        <rect
          key={`${column}-${row}`}
          x={column * PITCH}
          y={row * PITCH}
          width={SIDE}
          height={SIDE}
          className="opacity-30 motion-safe:animate-pixel"
          style={{ animationDelay: `${(index - TRAIL.length) * STEP_MS}ms` }}
        />
      ))}
    </svg>
  )
}
