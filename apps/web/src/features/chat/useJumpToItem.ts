import { useCallback, useEffect, useRef } from "react"
import { useMessageScroller } from "@/components/ui/message-scroller"
import { prefersReducedMotion } from "@/lib/motion"

const GLIDE_SCREENS = 1.5
const GLIDE_MAX_MS = 900
const STEADY_FRAMES = 4
const MAX_FRAMES = 40
const INTENT_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const

export const useJumpToItem = (viewport: HTMLElement | null): ((itemId: string) => void) => {
  const { scrollToMessage } = useMessageScroller()
  const cancel = useRef<() => void>(undefined)
  useEffect(() => () => cancel.current?.(), [viewport])

  return useCallback(
    (itemId) => {
      cancel.current?.()
      const item = viewport?.querySelector(`[data-message-id="${CSS.escape(itemId)}"]`)
      if (viewport === null || item == null) return
      let frame = 0
      let timer = 0
      const stop = () => {
        cancelAnimationFrame(frame)
        clearTimeout(timer)
        viewport.removeEventListener("scrollend", hold)
        for (const type of INTENT_EVENTS) viewport.removeEventListener(type, stop)
      }
      const hold = () => {
        clearTimeout(timer)
        viewport.removeEventListener("scrollend", hold)
        let steady = 0
        let frames = 0
        const step = () => {
          const before = viewport.scrollTop
          scrollToMessage(itemId, { behavior: "auto" })
          steady = Math.abs(viewport.scrollTop - before) < 1 ? steady + 1 : 0
          frames += 1
          if (steady >= STEADY_FRAMES || frames >= MAX_FRAMES) stop()
          else frame = requestAnimationFrame(step)
        }
        step()
      }
      cancel.current = stop
      for (const type of INTENT_EVENTS) viewport.addEventListener(type, stop, { passive: true })
      const away = Math.abs(item.getBoundingClientRect().top - viewport.getBoundingClientRect().top)
      if (prefersReducedMotion() || away > viewport.clientHeight * GLIDE_SCREENS) {
        hold()
        return
      }
      viewport.addEventListener("scrollend", hold)
      timer = window.setTimeout(hold, GLIDE_MAX_MS)
      scrollToMessage(itemId, { behavior: "smooth" })
    },
    [scrollToMessage, viewport],
  )
}
