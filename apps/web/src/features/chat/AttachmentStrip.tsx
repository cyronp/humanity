import { ChevronLeft, ChevronRight } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { Hint } from "@/components/Hint"
import { AttachmentGroup } from "@/components/ui/attachment"
import { Button } from "@/components/ui/button"
import { prefersReducedMotion } from "@/lib/motion"
import { NO_EDGES, scrollEdges } from "./scrollEdges.ts"

const PAGE_SHARE = 0.7

const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? "instant" : "smooth")

export function AttachmentStrip({ children }: { readonly children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState(NO_EDGES)

  const measure = useCallback(() => {
    if (track.current === null || strip.current === null) return
    const { scrollLeft, clientWidth, scrollWidth } = track.current
    const next = scrollEdges({
      scrollLeft,
      clientWidth,
      scrollWidth,
      room: strip.current.clientWidth,
    })
    setEdges((current) =>
      current.overflows === next.overflows &&
      current.start === next.start &&
      current.end === next.end
        ? current
        : next,
    )
  }, [])

  useEffect(() => {
    if (track.current === null) return
    const observer = new ResizeObserver(measure)
    observer.observe(track.current)
    return () => observer.disconnect()
  }, [measure])

  const known = useRef<ReadonlySet<Element>>(undefined)
  useLayoutEffect(() => {
    if (track.current === null) return
    const row = track.current
    const before = known.current
    const items = Array.from(row.children)
    known.current = new Set(items)
    const added = before && items.filter((item) => !before.has(item)).at(-1)
    if (added instanceof HTMLElement) {
      row.scrollTo({
        left: added.offsetLeft - (row.clientWidth - added.offsetWidth) / 2,
        behavior: scrollBehavior(),
      })
    }
    measure()
  })

  const page = (direction: -1 | 1) => {
    if (track.current === null) return
    track.current.scrollBy({
      left: direction * track.current.clientWidth * PAGE_SHARE,
      behavior: scrollBehavior(),
    })
  }

  return (
    <div ref={strip} className="flex w-full min-w-0 items-center">
      <AttachmentGroup
        ref={track}
        role="group"
        aria-label="Attachments"
        onScroll={measure}
        className="relative flex-1 scroll-px-10 gap-2 px-[7px] [--scroll-fade-size:2.5rem]"
      >
        {children}
      </AttachmentGroup>
      {edges.overflows && (
        <div className="flex shrink-0 items-center gap-0.5 pr-3">
          <PageButton
            label="Show earlier attachments"
            disabled={!edges.start}
            onClick={() => page(-1)}
          >
            <ChevronLeft />
          </PageButton>
          <PageButton label="Show more attachments" disabled={!edges.end} onClick={() => page(1)}>
            <ChevronRight />
          </PageButton>
        </div>
      )}
    </div>
  )
}

function PageButton({
  label,
  disabled,
  onClick,
  children,
}: {
  readonly label: string
  readonly disabled: boolean
  readonly onClick: () => void
  readonly children: ReactNode
}) {
  return (
    <Hint label={label}>
      <Button
        type="button"
        variant="muted"
        size="icon-xs"
        aria-label={label}
        disabled={disabled}
        tabIndex={-1}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
      >
        {children}
      </Button>
    </Hint>
  )
}
