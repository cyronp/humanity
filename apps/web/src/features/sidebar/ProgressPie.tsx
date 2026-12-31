import type { SVGProps } from "react"

const CENTER = 7
const RADIUS = 3.7

export const quartersOf = (done: number, total: number): number => {
  if (total <= 0 || done <= 0) return 0
  return done >= total ? 4 : Math.min(3, Math.max(1, Math.round((4 * done) / total)))
}

const wedge = (quarters: number): string => {
  const angle = (quarters / 4) * 2 * Math.PI
  const x = CENTER + RADIUS * Math.sin(angle)
  const y = CENTER - RADIUS * Math.cos(angle)
  const large = quarters > 2 ? 1 : 0
  return `M7 7V${CENTER - RADIUS}A${RADIUS} ${RADIUS} 0 ${large} 1 ${x.toFixed(3)} ${y.toFixed(3)}Z`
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
      {quarters === 4 ? (
        <circle cx="7" cy="7" r={RADIUS} fill="currentColor" />
      ) : (
        quarters > 0 && <path d={wedge(quarters)} fill="currentColor" />
      )}
    </svg>
  )
}
