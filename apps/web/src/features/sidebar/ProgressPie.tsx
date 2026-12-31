import { cn } from "cn"
import type { SVGProps } from "react"

const CENTER = 7
const RADIUS = 3.7

export const quartersOf = (done: number, total: number): number => {
  if (total <= 0 || done <= 0) return 0
  return done >= total ? 4 : Math.min(3, Math.max(1, Math.round((4 * done) / total)))
}

export function ProgressPie({
  done,
  total,
  ...props
}: SVGProps<SVGSVGElement> & { readonly done: number; readonly total: number }) {
  const quarters = quartersOf(done, total)
  return (
    <svg viewBox="0 0 14 14" fill="none" {...props}>
      <circle cx="7" cy="7" r="5.8" stroke="currentColor" strokeWidth="1.25" />
      <circle
        cx={CENTER}
        cy={CENTER}
        r={RADIUS / 2}
        stroke="currentColor"
        strokeWidth={RADIUS}
        pathLength={4}
        strokeDasharray={`${quarters} 8`}
        transform={`rotate(-90 ${CENTER} ${CENTER})`}
        className={cn(
          "transition-[stroke-dasharray] duration-200 ease-out",
          quarters === 0 && "opacity-0",
        )}
      />
    </svg>
  )
}
