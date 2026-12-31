import { useLayoutEffect, useState } from "react"
import { createPortal } from "react-dom"
import { useMessageScroller } from "@/components/ui/message-scroller"
import type { TranscriptEntry, TranscriptFind } from "./transcriptIndex.ts"
import { glideBehavior } from "@/lib/motion"

const sourceOf = (entry: TranscriptEntry) => {
  if (entry.toolUseId !== undefined) {
    const id = CSS.escape(entry.toolUseId)
    return `[data-find-tool="${id}"], [data-plan="${id}"]`
  }
  if (entry.kind === "prompt") return "[data-slot=bubble-content]"
  if (entry.kind === "error") return "[data-slot=alert-description], [data-find-error]"
  return entry.inTrace
    ? "[data-find-step] .agent-reply:not([data-find-tool] *)"
    : ".agent-reply:not([data-plan] *, [data-find-step] *, [data-find-tool] *)"
}

// A phrase can run across emphasis, links, or several syntax-highlighted tokens.
const rangesIn = (root: Element, pattern: RegExp): Range[] => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Array<{ node: Text; start: number }> = []
  let text = ""
  let block: Element | null = null
  for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
    const parent = node.parentElement
    if (
      !parent ||
      parent.closest(
        "[aria-hidden=true], .sr-only, [hidden], [data-slot=button], [data-find-context]",
      )
    )
      continue
    const next = parent.closest(
      "p, li, pre, td, th, h1, h2, h3, h4, h5, h6, [data-find-tool] .truncate",
    )
    if (block !== next) text += "\n"
    block = next
    nodes.push({ node, start: text.length })
    text += node.data
  }
  const ranges: Range[] = []
  let at = 0
  for (const match of text.matchAll(pattern)) {
    const end = match.index + match[0].length
    while (nodes[at + 1] && nodes[at + 1]!.start <= match.index) at++
    const first = nodes[at]!
    while (nodes[at + 1] && nodes[at + 1]!.start < end) at++
    const last = nodes[at]!
    const range = new Range()
    range.setStart(first.node, match.index - first.start)
    range.setEnd(last.node, end - last.start)
    ranges.push(range)
  }
  return ranges
}

// The registry belongs to the document. Only remove ranges owned by this pane.
const paint = (name: string, ranges: Range[]) => {
  if (!CSS.highlights) return
  const highlight = CSS.highlights.get(name) ?? new Highlight()
  for (const range of ranges) highlight.add(range)
  CSS.highlights.set(name, highlight)
  return () => {
    for (const range of ranges) highlight.delete(range)
    if (!highlight.size) CSS.highlights.delete(name)
  }
}

export function TranscriptHighlights({
  viewport,
  owners,
  find,
  top,
  bottom,
}: {
  readonly viewport: HTMLElement
  readonly owners: ReadonlyMap<string, string>
  readonly find: TranscriptFind
  readonly top: number
  readonly bottom: number
}) {
  const { scrollToMessage } = useMessageScroller()
  const [fallback, setFallback] = useState<Element | null>(null)
  const { hits, current, pattern } = find
  const entry = hits[current]
  useLayoutEffect(() => {
    const item = entry && owners.get(entry.messageId)
    const row = item && viewport.querySelector(`[data-message-id="${CSS.escape(item)}"]`)
    const groups = new Map<string, Map<string, number[]>>()
    hits.forEach((entry, index) => {
      const item = owners.get(entry.messageId)
      if (item === undefined) return
      const sources = groups.get(item) ?? new Map<string, number[]>()
      const selector = sourceOf(entry)
      const indices = sources.get(selector) ?? []
      indices.push(index)
      sources.set(selector, indices)
      groups.set(item, sources)
    })
    let clear: (() => void) | undefined
    let active: Range | undefined
    const update = () => {
      clear?.()
      const matches: Range[] = []
      active = undefined
      for (const message of viewport.querySelectorAll<HTMLElement>("[data-message-id]")) {
        const sources = groups.get(message.dataset["messageId"]!)
        if (!sources) continue
        for (const [selector, indices] of sources) {
          let position = 0
          for (const root of message.querySelectorAll(selector)) {
            for (const range of rangesIn(root, pattern)) {
              if (position === indices.length) break
              if (indices[position++] === current) active = range
              else matches.push(range)
            }
          }
        }
      }
      // A tool summary can abbreviate its full path or show a verb instead of the tool name.
      setFallback(
        !active && row && entry
          ? ((entry.toolUseId ? row.querySelector(sourceOf(entry)) : null) ?? row)
          : null,
      )
      const reset = paint("thread-match", matches)
      const resetActive = paint("thread-current", active ? [active] : [])
      clear = () => {
        reset?.()
        resetActive?.()
      }
    }
    update()
    // Let the scroller own the jump so live updates don't pull the reader back to the end.
    const reveal = () => {
      if (!item || !row) return
      const rect = (
        active ??
        row.querySelector("[data-find-context]") ??
        row
      ).getBoundingClientRect()
      const pane = viewport.getBoundingClientRect()
      const start = pane.top + top
      const end = pane.bottom - bottom
      if (rect.top < start || rect.bottom > end) {
        const offset = rect.top - row.getBoundingClientRect().top
        scrollToMessage(item, {
          behavior: glideBehavior(rect.top - start, end - start),
          scrollMargin: Math.max(0, (end - start - rect.height) / 2) - offset,
        })
      }
    }
    const frame = requestAnimationFrame(reveal)
    // Historical rows mount as the reader scrolls. Markdown can also finish rendering later.
    const observer = new MutationObserver((mutations) => {
      if (
        mutations.some(({ target }) => {
          const element = target instanceof Element ? target : target.parentElement
          const row = element?.closest<HTMLElement>("[data-message-id]")
          return row && groups.has(row.dataset["messageId"]!)
        })
      )
        update()
    })
    observer.observe(viewport, { childList: true, subtree: true, characterData: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      clear?.()
    }
  }, [viewport, owners, hits, current, entry, pattern, top, bottom, scrollToMessage])

  if (!fallback || !entry) return null
  const { text, start, end } = entry
  return createPortal(
    <div
      data-find-context
      className="pl-6 text-xs wrap-anywhere whitespace-pre-wrap text-muted-foreground"
    >
      {text.slice(Math.max(0, start - 50), start)}
      <mark className="bg-warning text-warning-foreground">{text.slice(start, end)}</mark>
      {text.slice(end, end + 50)}
    </div>,
    fallback,
  )
}
