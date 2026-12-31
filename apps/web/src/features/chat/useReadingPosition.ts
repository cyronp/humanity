import { useLayoutEffect } from "react"

interface Position {
  id: string
  offset: number
}
const positions = new Map<string, Position>()
const selector = "[data-turn-anchor]"

export function useReadingPosition(
  key: string | undefined,
  viewport: HTMLElement | null,
  enabled: boolean,
) {
  useLayoutEffect(() => {
    if (!key || !viewport || !enabled) return
    let restore = positions.get(key)
    const before = viewport.getBoundingClientRect().top
    const rows = () => viewport.querySelectorAll<HTMLElement>(selector)
    const remember = () => {
      if (restore) return
      if (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 12) {
        positions.delete(key)
        return
      }
      const list = rows()
      let low = 0,
        high = list.length
      while (low < high) {
        const mid = (low + high) >>> 1
        if (list[mid]!.getBoundingClientRect().bottom <= before) low = mid + 1
        else high = mid
      }
      const anchor = list[low]
      if (!anchor?.dataset.turnAnchor) return
      positions.delete(key)
      if (positions.size >= 100) positions.delete(positions.keys().next().value!)
      positions.set(key, {
        id: anchor.dataset.turnAnchor,
        offset: anchor.getBoundingClientRect().top - before,
      })
    }
    const align = () => {
      if (!restore) return
      const anchor = viewport.querySelector<HTMLElement>(
        '[data-turn-anchor="' + CSS.escape(restore.id) + '"]',
      )
      if (anchor) {
        const delta = anchor.getBoundingClientRect().top - before - restore.offset
        if (Math.abs(delta) > 1) viewport.scrollBy({ top: delta, behavior: "instant" })
      }
    }
    const cancel = () => {
      restore = undefined
    }
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(remember)
    }
    const events = ["wheel", "touchstart", "pointerdown", "keydown"]
    const observer = new ResizeObserver(align)
    if (restore) {
      align()
      frame = requestAnimationFrame(align)
      if (viewport.firstElementChild) observer.observe(viewport.firstElementChild)
    }
    const timeout = setTimeout(cancel, 1200)
    for (const event of events) viewport.addEventListener(event, cancel, { passive: true })
    viewport.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      clearTimeout(timeout)
      observer.disconnect()
      cancelAnimationFrame(frame)
      for (const event of events) viewport.removeEventListener(event, cancel)
      viewport.removeEventListener("scroll", onScroll)
    }
  }, [key, viewport, enabled])
  return !!key && enabled && positions.has(key)
}
