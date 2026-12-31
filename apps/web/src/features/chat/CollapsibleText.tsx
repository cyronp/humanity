import { ChevronDown } from "lucide-react"
import { cn } from "cn"
import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { EASE_OUT, glideIntoView, prefersReducedMotion, SLOW_MS } from "@/lib/motion"

const CLIP_REM = 16
const MOVES_UP_TO = 4
const COLLAPSE_PAST = 1.25

const rootFontSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16

export function CollapsibleText({
  children,
  reveal,
}: {
  readonly children: ReactNode
  readonly reveal: boolean
}) {
  const textRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [expanded, setExpanded] = useState(reveal)
  const [revealed, setRevealed] = useState(reveal)
  if (reveal !== revealed) {
    setRevealed(reveal)
    if (reveal) setExpanded(true)
  }

  useLayoutEffect(() => {
    const text = textRef.current
    if (text === null) return
    const measure = () => setLong(text.offsetHeight > CLIP_REM * COLLAPSE_PAST * rootFontSize())
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(text)
    return () => observer.disconnect()
  }, [])

  const clipped = long && !expanded
  const toggled = useRef(false)
  const toggle = () => {
    toggled.current = true
    setExpanded(!expanded)
  }
  useLayoutEffect(() => {
    if (!toggled.current) return
    toggled.current = false
    const box = boxRef.current
    const text = textRef.current
    if (box === null || text === null) return
    const whole = text.offsetHeight
    if (!prefersReducedMotion() && whole < window.innerHeight * MOVES_UP_TO) {
      const heights = [`${CLIP_REM * rootFontSize()}px`, `${whole}px`]
      box.animate(
        { maxHeight: expanded ? heights : heights.toReversed() },
        { duration: SLOW_MS, easing: EASE_OUT },
      )
    }
    if (!expanded && frameRef.current !== null) glideIntoView(frameRef.current, "nearest")
  }, [expanded])

  return (
    <div ref={frameRef}>
      <div
        ref={boxRef}
        className={cn(long && "overflow-clip", clipped && "mask-b-from-60%")}
        style={clipped ? { maxHeight: `${CLIP_REM}rem` } : undefined}
      >
        <div ref={textRef}>{children}</div>
      </div>
      {long && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={toggle}
          className="mt-1 flex items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronDown
            className={cn("size-3.5 transition-transform duration-200", expanded && "rotate-180")}
          />
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  )
}
