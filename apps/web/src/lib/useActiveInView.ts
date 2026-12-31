import { type RefObject, useEffect, useRef } from "react"
import { prefersReducedMotion } from "./motion.ts"

export const useActiveInView = (
  strip: RefObject<HTMLElement | null>,
  active: string | null | undefined,
  count: number,
): void => {
  const settled = useRef(false)
  useEffect(() => {
    const tab = strip.current?.querySelector("[role=tab][aria-selected=true]")
    if (tab == null) return
    const smooth = settled.current && !prefersReducedMotion()
    settled.current = true
    tab.scrollIntoView({
      block: "nearest",
      inline: "center",
      behavior: smooth ? "smooth" : "instant",
    })
  }, [strip, active, count])
}
