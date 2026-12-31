import { useEffect, useEffectEvent, useRef } from "react"
import { useMessageScroller, useMessageScrollerScrollable } from "@/components/ui/message-scroller"
import { glideToItem } from "@/lib/motion"

export function PlanInView({
  confirmationId,
  itemId,
  viewport,
  inset,
}: {
  readonly confirmationId: string
  readonly itemId: string
  readonly viewport: HTMLElement | null
  readonly inset: number
}) {
  const { scrollToMessage } = useMessageScroller()
  const { end } = useMessageScrollerScrollable()
  const readsElsewhere = useRef(false)
  useEffect(() => {
    readsElsewhere.current = end
  }, [end])

  const showItsStart = useEffectEvent(() => {
    const item = viewport?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(itemId)}"]`)
    if (viewport === null || item == null) return
    const top = Number.parseFloat(getComputedStyle(item.parentElement ?? item).paddingTop) || 0
    if (item.offsetHeight <= viewport.clientHeight - top - inset) return
    scrollToMessage(itemId, { behavior: glideToItem(viewport, itemId) })
  })

  useEffect(() => {
    if (viewport === null || readsElsewhere.current) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => showItsStart())
    })
    return () => cancelAnimationFrame(frame)
  }, [confirmationId, viewport])
  return null
}
