import { Quote } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { citation } from "./blocks.ts"
import { sendToComposer, useHasComposer } from "./composerBus.ts"

const WIDTH = 170
const HEIGHT = 30
const GAP = 8

interface SelectionAction {
  readonly text: string
  readonly left: number
  readonly top: number
}

function selectedReply(
  viewport: HTMLElement,
  topInset: number,
  bottomInset: number,
): SelectionAction | undefined {
  const selection = document.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return
  const range = selection.getRangeAt(0)
  const start = range.startContainer
  const reply = (start instanceof Element ? start : start.parentElement)?.closest(".agent-reply")
  if (!reply || !viewport.contains(reply) || !reply.contains(range.endContainer)) return
  const text = selection.toString()
  if (text.trim() === "") return

  // Anchor to the finished selection, independent of the direction of the drag.
  const pane = viewport.getBoundingClientRect()
  const end = pane.height - bottomInset
  const rect = range.getBoundingClientRect()
  const top = rect.top - pane.top
  const bottom = rect.bottom - pane.top
  if (bottom < topInset || top > end || end - topInset < HEIGHT) return
  const center = (rect.left + rect.right) / 2 - pane.left
  const above = top - HEIGHT - GAP
  if (above < topInset && bottom + GAP + HEIGHT > end) {
    // A selection taller than the reading area leaves no room above or below.
    const margin = reply.getBoundingClientRect().left - pane.left - WIDTH - GAP
    return { text, left: Math.max(GAP, margin), top: topInset + GAP }
  }
  return {
    text,
    left: Math.max(GAP, Math.min(center - WIDTH / 2, viewport.clientWidth - WIDTH - GAP)),
    top: above >= topInset ? above : bottom + GAP,
  }
}

export function CiteSelection({
  sessionId,
  viewport,
  topInset,
  bottomInset,
}: {
  readonly sessionId: string
  readonly viewport: HTMLElement
  readonly topInset: number
  readonly bottomInset: number
}) {
  const enabled = useHasComposer(sessionId)
  const button = useRef<HTMLDivElement>(null)
  const [action, setAction] = useState<SelectionAction>()
  useEffect(() => {
    if (!enabled) return
    let dragging = false
    let dismissed = false
    const update = () => {
      if (!dragging && !dismissed) setAction(selectedReply(viewport, topInset, bottomInset))
    }
    const changed = () => {
      dismissed = false
      update()
    }
    const down = (event: PointerEvent) => {
      if (event.target instanceof Node && button.current?.contains(event.target)) return
      dragging = true
      setAction(undefined)
    }
    const up = () => {
      if (!dragging) return
      dragging = false
      update()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismissed = true
        setAction(undefined)
      }
    }
    document.addEventListener("pointerdown", down)
    document.addEventListener("pointerup", up)
    document.addEventListener("pointercancel", up)
    document.addEventListener("selectionchange", changed)
    document.addEventListener("keydown", escape)
    viewport.addEventListener("scroll", update, true)
    const observer = new ResizeObserver(update)
    observer.observe(viewport)
    return () => {
      document.removeEventListener("pointerdown", down)
      document.removeEventListener("pointerup", up)
      document.removeEventListener("pointercancel", up)
      document.removeEventListener("selectionchange", changed)
      document.removeEventListener("keydown", escape)
      viewport.removeEventListener("scroll", update, true)
      observer.disconnect()
    }
  }, [enabled, viewport, topInset, bottomInset])

  if (!enabled || action === undefined) return null
  return (
    <div
      ref={button}
      className="absolute z-20 flex animate-in fade-in-0 zoom-in-95 duration-100 ease-out items-center justify-center gap-1.5 rounded-full border-border bg-popover text-popover-foreground shadow-md hover:bg-accent"
      style={{ left: action.left, top: action.top, width: WIDTH, height: HEIGHT }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => {
          const { text, label } = citation(action.text)
          if (sendToComposer(sessionId, text, label)) document.getSelection()?.removeAllRanges()
          setAction(undefined)
        }}
      >
        <Quote />
        Cite
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => {
          if (sendToComposer(sessionId, "/side " + action.text + "\n"))
            document.getSelection()?.removeAllRanges()
          setAction(undefined)
        }}
      >
        Side chat
      </Button>
    </div>
  )
}
