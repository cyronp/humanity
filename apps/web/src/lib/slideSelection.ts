import { BASE_MS, EASE_OUT, prefersReducedMotion } from "./motion.ts"

export interface SelectionBox {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export const slideFrames = (from: SelectionBox, to: SelectionBox) => [
  {
    translate: `${from.left - to.left}px ${from.top - to.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
  },
  { translate: "0px 0px", width: `${to.width}px`, height: `${to.height}px` },
]

const SELECTED =
  ":is([data-state=on], [aria-selected=true], [aria-pressed=true], [aria-current=page], [aria-current=true])"

export const slideSelection = (node: HTMLElement | null) => {
  if (node === null) return
  const find = () => node.querySelector<HTMLElement>(SELECTED)
  let selected = find()
  const observer = new MutationObserver(() => {
    const next = find()
    if (next === selected || next === null) return
    const from = selected
    selected = next
    if (from === null || !from.isConnected || prefersReducedMotion()) return
    const start = from.getBoundingClientRect()
    const end = next.getBoundingClientRect()
    if (start.width === 0 || end.width === 0) return
    next.animate(slideFrames(start, end), {
      duration: BASE_MS,
      easing: EASE_OUT,
      pseudoElement: "::before",
    })
  })
  observer.observe(node, {
    subtree: true,
    attributeFilter: ["data-state", "aria-selected", "aria-pressed", "aria-current"],
  })
  return () => observer.disconnect()
}
