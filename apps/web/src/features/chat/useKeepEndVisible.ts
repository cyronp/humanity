import { useLayoutEffect, useRef } from "react"
import { glideBehavior } from "@/lib/motion"

const TOLERANCE = 8

export const hiddenByInset = ({
  end,
  bottom,
  before,
  after,
}: {
  readonly end: number
  readonly bottom: number
  readonly before: number
  readonly after: number
}): number => {
  const wasVisible = end <= bottom - before + TOLERANCE
  return wasVisible ? Math.max(0, end - (bottom - after)) : 0
}

export const useKeepEndVisible = (
  viewport: HTMLElement | null,
  content: HTMLElement | null,
  inset: number,
) => {
  const previous = useRef(inset)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = inset
    if (viewport === null || content === null || inset <= before) return
    const last = [
      ...content.querySelectorAll<HTMLElement>(":scope > [data-slot=message-scroller-item]"),
    ].at(-1)
    if (last === undefined) return
    const hidden = hiddenByInset({
      end: last.getBoundingClientRect().bottom,
      bottom: viewport.getBoundingClientRect().bottom,
      before,
      after: inset,
    })
    if (hidden > 0)
      viewport.scrollBy({ top: hidden, behavior: glideBehavior(hidden, viewport.clientHeight) })
  }, [viewport, content, inset])
}
